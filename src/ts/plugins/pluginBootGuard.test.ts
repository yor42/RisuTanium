// @vitest-environment jsdom

/**
 * The loading record of `pluginBootGuard.ts`: what is written, in which order, and when an entry leaves it.
 * The byte store is an in-memory fake whose writes a test can hold; timers are fake, iframes are real elements of the
 * jsdom page, and a plugin's settle signal is a `message` event whose `source` is that iframe's window.
 * Every case here is a guard for the new module (no pre-fix base has it).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from '../storage/store/contract'

const appStoreMock = vi.hoisted(() => ({
    store: null as unknown,
    kind: 'tauri' as 'tauri' | 'node' | 'throws',
}))

vi.mock('../storage/store/appStore', () => ({
    getAppStore: async () => appStoreMock.store,
    getAppStoreKind: async () => {
        if (appStoreMock.kind === 'throws') throw new Error('no store')
        return appStoreMock.kind
    },
}))

import {
    LOAD_CAP_MS,
    PLUGIN_BOOT_RECORD_KEY,
    SETTLE_GRACE_MS,
    WRITE_WAIT_MS,
    disablePluginBootGuardForPage,
    recordPluginsStarting,
    resetPluginBootGuardForTests,
    watchPluginFrame,
} from './pluginBootGuard'
import { resetPageStorageModeForTests, setPageStorageMode } from '../storage/pageStorageMode'

type Write = { bytes: Uint8Array, release: () => void, fail: (error: Error) => void }

function makeStore(options: { hold?: boolean, failWrites?: boolean } = {}) {
    const items = new Map<string, Uint8Array>()
    const writes: Write[] = []
    let inFlight = 0
    const state = { maxInFlight: 0 }
    const store = {
        capabilities: { conditionalWrites: false },
        async read(key: string) {
            return { bytes: items.get(key) ?? null, version: null }
        },
        async write(key: string, bytes: Uint8Array) {
            inFlight += 1
            state.maxInFlight = Math.max(state.maxInFlight, inFlight)
            let release: () => void = () => {}
            let fail: (error: Error) => void = () => {}
            const gate = options.hold === true
                ? new Promise<void>((resolve, reject) => { release = resolve; fail = reject })
                : Promise.resolve()
            writes.push({ bytes, release, fail })
            try {
                await gate
                if (options.failWrites === true) {
                    throw new Error('write failed')
                }
                items.set(key, bytes)
                return { version: null }
            } finally {
                inFlight -= 1
            }
        },
    } as unknown as ByteStore
    appStoreMock.store = store
    const loading = (): string[] | null => {
        const bytes = items.get(PLUGIN_BOOT_RECORD_KEY)
        return bytes === undefined ? null : (JSON.parse(new TextDecoder().decode(bytes)) as { loading: string[] }).loading
    }
    return { store, items, writes, state, loading }
}

/** Lets promise chains settle without moving the fake clock. */
async function flush(): Promise<void> {
    for (let i = 0; i < 8; i++) {
        await vi.advanceTimersByTimeAsync(0)
    }
}

const frames: HTMLIFrameElement[] = []

function makeFrame(): HTMLIFrameElement {
    const iframe = document.createElement('iframe')
    document.body.appendChild(iframe)
    frames.push(iframe)
    return iframe
}

function post(source: Window | null, data: unknown): void {
    window.dispatchEvent(new MessageEvent('message', { data, source }))
}

const settleFrom = (iframe: HTMLIFrameElement) => post(iframe.contentWindow, { type: 'PLUGIN_SETTLED' })

beforeEach(() => {
    vi.useFakeTimers()
    appStoreMock.kind = 'tauri'
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetPluginBootGuardForTests()
    resetPageStorageModeForTests()
    for (const iframe of frames.splice(0)) {
        iframe.remove()
    }
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('when an entry leaves the record', () => {
    test('S2: after the settle signal the entry stays for the grace period and then leaves', async () => {
        const mem = makeStore()
        const frame = makeFrame()
        await recordPluginsStarting(['A'])
        watchPluginFrame('A', frame)
        expect(mem.loading()).toEqual(['A'])

        settleFrom(frame)
        await vi.advanceTimersByTimeAsync(SETTLE_GRACE_MS - 100)
        await flush()
        expect(mem.loading()).toEqual(['A'])

        await vi.advanceTimersByTimeAsync(100)
        await flush()
        expect(mem.loading()).toEqual([])
    })

    test('S3: a plugin that never settles leaves at the cap and not before', async () => {
        const mem = makeStore()
        const frame = makeFrame()
        await recordPluginsStarting(['A'])
        watchPluginFrame('A', frame)

        await vi.advanceTimersByTimeAsync(LOAD_CAP_MS - 1000)
        await flush()
        expect(mem.loading()).toEqual(['A'])

        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(mem.loading()).toEqual([])
    })

    test('S13: a message of another type from the plugin frame does not clear its entry', async () => {
        const mem = makeStore()
        const frame = makeFrame()
        await recordPluginsStarting(['A'])
        watchPluginFrame('A', frame)

        post(frame.contentWindow, { type: 'CALL_ROOT', method: 'getDatabase' })
        await vi.advanceTimersByTimeAsync(SETTLE_GRACE_MS + 100)
        await flush()

        expect(mem.loading()).toEqual(['A'])
    })

    test('I2: the settle signal of one frame leaves the other plugin in the record', async () => {
        const mem = makeStore()
        const frameA = makeFrame()
        const frameB = makeFrame()
        await recordPluginsStarting(['A', 'B'])
        watchPluginFrame('A', frameA)
        watchPluginFrame('B', frameB)

        settleFrom(frameA)
        await vi.advanceTimersByTimeAsync(SETTLE_GRACE_MS)
        await flush()

        expect(mem.loading()).toEqual(['B'])
    })

    test('I2: a settle signal from a window that is no watched frame changes nothing', async () => {
        const mem = makeStore()
        const frame = makeFrame()
        await recordPluginsStarting(['A'])
        watchPluginFrame('A', frame)

        post(window, { type: 'PLUGIN_SETTLED' })
        await vi.advanceTimersByTimeAsync(SETTLE_GRACE_MS + 100)
        await flush()

        expect(mem.loading()).toEqual(['A'])
    })

    test('I2: a new batch replaces the set, and the old batch\'s frame can no longer clear a name', async () => {
        const mem = makeStore()
        const oldFrame = makeFrame()
        await recordPluginsStarting(['A'])
        watchPluginFrame('A', oldFrame)
        await recordPluginsStarting(['A'])

        settleFrom(oldFrame)
        await vi.advanceTimersByTimeAsync(SETTLE_GRACE_MS + 100)
        await flush()

        expect(mem.loading()).toEqual(['A'])
    })
})

describe('the write chain', () => {
    test('S1b: a call resolves only after the write of its own batch, not on the write already in flight', async () => {
        const mem = makeStore({ hold: true })
        const first = recordPluginsStarting(['A'])
        await flush()
        expect(mem.writes).toHaveLength(1)
        let secondDone = false
        const second = recordPluginsStarting(['A', 'C']).then(() => { secondDone = true })

        mem.writes[0].release()
        await first
        await flush()
        expect(secondDone).toBe(false)
        expect(mem.writes).toHaveLength(2)

        mem.writes[1].release()
        await second
        expect(secondDone).toBe(true)
        expect(mem.loading()).toEqual(['A', 'C'])
    })

    test('never two writes are in flight, and the last bytes are the newest state', async () => {
        const mem = makeStore({ hold: true })
        const frame = makeFrame()
        const first = recordPluginsStarting(['A', 'B'])
        await flush()
        watchPluginFrame('A', frame)
        settleFrom(frame)
        await vi.advanceTimersByTimeAsync(SETTLE_GRACE_MS)
        await flush()
        const second = recordPluginsStarting(['B', 'D'])
        await flush()

        let released = 0
        for (let guard = 0; guard < 10; guard++) {
            await flush()
            if (released >= mem.writes.length) break
            mem.writes[released++].release()
        }
        await Promise.all([first, second])

        expect(mem.state.maxInFlight).toBe(1)
        expect(mem.loading()).toEqual(['B', 'D'])
    })

    test('S9: a write that never settles lets the call return after the write wait', async () => {
        makeStore({ hold: true })
        let done = false
        void recordPluginsStarting(['A']).then(() => { done = true })

        await vi.advanceTimersByTimeAsync(WRITE_WAIT_MS - 1)
        expect(done).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        await flush()

        expect(done).toBe(true)
    })

    test('a throwing write resolves the call and the next change writes again', async () => {
        const mem = makeStore({ failWrites: true })

        await expect(recordPluginsStarting(['A'])).resolves.toBeUndefined()

        expect(mem.writes).toHaveLength(1)
        await expect(recordPluginsStarting(['B'])).resolves.toBeUndefined()
        expect(mem.writes).toHaveLength(2)
    })

    test('a throwing store selection resolves the call', async () => {
        makeStore()
        appStoreMock.kind = 'throws'

        await expect(recordPluginsStarting(['A'])).resolves.toBeUndefined()
    })
})

describe('when the guard writes nothing', () => {
    test('S8: a read-only page writes nothing', async () => {
        const mem = makeStore()
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'tree' })

        await recordPluginsStarting(['A'])

        expect(mem.writes).toHaveLength(0)
    })

    test('S8: a page whose mode is not decided writes nothing', async () => {
        const mem = makeStore()
        resetPageStorageModeForTests()

        await recordPluginsStarting(['A'])

        expect(mem.writes).toHaveLength(0)
    })

    test('S8: a Node store writes nothing, now or later', async () => {
        const mem = makeStore()
        appStoreMock.kind = 'node'

        await recordPluginsStarting(['A'])
        await recordPluginsStarting(['B'])

        expect(mem.writes).toHaveLength(0)
    })

    test('a page that turns read-only while a write is held writes no further record', async () => {
        const mem = makeStore({ hold: true })
        const first = recordPluginsStarting(['A'])
        await flush()
        const second = recordPluginsStarting(['A', 'C'])
        await flush()

        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'tree' })
        mem.writes[0].release()
        await first
        await second
        await flush()

        expect(mem.writes).toHaveLength(1)
    })

    test('S7: after the guard is disabled a newer record keeps its bytes through loads and settles', async () => {
        const mem = makeStore()
        const planted = new TextEncoder().encode(JSON.stringify({ v: 2, loading: ['A'], extra: true }))
        mem.items.set(PLUGIN_BOOT_RECORD_KEY, planted)
        const frame = makeFrame()
        disablePluginBootGuardForPage()

        await recordPluginsStarting(['A'])
        watchPluginFrame('A', frame)
        settleFrom(frame)
        await vi.advanceTimersByTimeAsync(LOAD_CAP_MS)
        await flush()

        expect(mem.writes).toHaveLength(0)
        expect(Array.from(mem.items.get(PLUGIN_BOOT_RECORD_KEY) ?? [])).toEqual(Array.from(planted))
    })
})
