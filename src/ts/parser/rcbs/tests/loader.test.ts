// The lazy loader: the engine module is imported only while the setting is effective, `sync` never throws or awaits, and
// every effective-value change drops the instance (at once or when the in-flight init resolves) and runs the reset hooks.
// The engine module is mocked, so no wasm is touched.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Deferred = { promise: Promise<void>, resolve: () => void, reject: (error: Error) => void }

function deferred(): Deferred {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<void>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

const h = vi.hoisted(() => ({
    imported: 0,
    loadCalls: 0,
    dropCalls: 0,
    dropResult: false,
    init: undefined as Deferred | undefined,
}))

vi.mock('../engine', () => {
    h.imported++
    return {
        loadEngine: () => {
            h.loadCalls++
            return h.init!.promise
        },
        dropEngine: () => {
            h.dropCalls++
            return h.dropResult
        },
    }
})

const ON = { useExperimental: true, rapidCbsEngine: true }
const OFF = { useExperimental: true, rapidCbsEngine: false }

async function flush(): Promise<void> {
    await vi.dynamicImportSettled()
    for (let turn = 0; turn < 3; turn++) {
        await new Promise<void>((done) => setTimeout(done, 0))
    }
}

async function freshLoader(): Promise<typeof import('../loader')> {
    vi.resetModules()
    return import('../loader')
}

beforeEach(() => {
    h.imported = 0
    h.loadCalls = 0
    h.dropCalls = 0
    h.dropResult = false
    h.init = deferred()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('loader while the setting is not effective', () => {
    test('T9 no view imports the engine, every sync returns off, an effective sync imports it once', async () => {
        const loader = await freshLoader()
        const views = [undefined, null, {}, { useExperimental: true }, { rapidCbsEngine: true }, OFF]

        for (const view of views) {
            expect(() => loader.sync(view)).not.toThrow()
            expect(loader.sync(view)).toBe('off')
        }
        await flush()
        expect(h.imported).toBe(0)

        expect(loader.sync(ON)).toBe('loading')
        await flush()
        expect(h.imported).toBe(1)
    })
})

describe('loader transitions', () => {
    test('T27g sync returns loading synchronously while the import is unsettled', async () => {
        const loader = await freshLoader()

        expect(loader.sync(ON)).toBe('loading')
        expect(loader.rcbsLoaderState()).toBe('loading')
        h.init!.resolve()
        await flush()
    })

    test('T27a off while init is pending drops once during the sync and once after resolution', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        await flush()
        expect(h.loadCalls).toBe(1)

        expect(loader.sync(OFF)).toBe('off')
        expect(h.dropCalls).toBe(1)

        h.dropResult = true
        h.init!.resolve()
        await flush()

        expect(h.dropCalls).toBe(2)
        expect(loader.rcbsLoaderState()).toBe('off')
        expect(loader.readyEngine()).toBeUndefined()
    })

    test('T27b off before the import settles never calls loadEngine', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        loader.sync(OFF)
        await flush()

        expect(h.loadCalls).toBe(0)
        expect(loader.rcbsLoaderState()).toBe('off')
    })

    test('T27c on, off, on before resolution ends ready without a drop after resolution', async () => {
        const loader = await freshLoader()
        h.dropResult = true
        loader.sync(ON)
        await flush()
        loader.sync(OFF)
        loader.sync(ON)
        await flush()
        const dropsBefore = h.dropCalls

        h.init!.resolve()
        await flush()

        expect(loader.rcbsLoaderState()).toBe('ready')
        expect(h.dropCalls).toBe(dropsBefore)
        expect(loader.readyEngine()).toBeDefined()
    })

    test('T27d hooks run once per change, never on an unchanged sync, and see final state', async () => {
        const loader = await freshLoader()
        const seen: string[] = []
        const second = vi.fn()
        const stop = loader.onRcbsReset(() => {
            seen.push(loader.rcbsLoaderState())
            throw new Error('hook failure')
        })
        loader.onRcbsReset(second)
        vi.spyOn(console, 'error').mockImplementation(() => {})

        expect(() => loader.sync(ON)).not.toThrow()
        loader.sync(ON)
        h.init!.resolve()
        await flush()
        expect(loader.rcbsLoaderState()).toBe('ready')
        h.dropResult = true
        loader.sync(OFF)
        loader.sync(OFF)

        expect(seen).toEqual(['loading', 'off'])
        expect(second).toHaveBeenCalledTimes(2)
        stop()
        loader.sync(ON)
        expect(seen).toHaveLength(2)
    })

    test('T27e a rejected init fails without retry on an unchanged sync, and retries on a re-toggle', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        await flush()
        h.init!.reject(new Error('init failed'))
        await flush()
        expect(loader.rcbsLoaderState()).toBe('failed')

        loader.sync(ON)
        await flush()
        expect(h.loadCalls).toBe(1)

        h.dropResult = true
        h.init = deferred()
        loader.sync(OFF)
        loader.sync(ON)
        await flush()

        expect(h.loadCalls).toBe(2)
        h.init.resolve()
        await flush()
        expect(loader.rcbsLoaderState()).toBe('ready')
    })

    test('T27f a trip from ready drops, stays tripped on an unchanged sync, and a re-toggle loads again', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        await flush()
        h.init!.resolve()
        await flush()
        h.dropResult = true

        loader.tripRcbs()

        expect(loader.rcbsLoaderState()).toBe('tripped')
        expect(h.dropCalls).toBe(1)
        loader.sync(ON)
        await flush()
        expect(loader.rcbsLoaderState()).toBe('tripped')
        expect(h.loadCalls).toBe(1)

        h.init = deferred()
        loader.sync(OFF)
        loader.sync(ON)
        await flush()
        expect(h.loadCalls).toBe(2)
    })

    test('T27h a drop that fails while off is retried by the next unchanged off sync', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        await flush()
        h.init!.resolve()
        await flush()

        loader.sync(OFF)
        expect(h.dropCalls).toBe(1)
        h.dropResult = true
        loader.sync(OFF)

        expect(h.dropCalls).toBe(2)
        loader.sync(OFF)
        expect(h.dropCalls).toBe(2)
    })

    test('T27i a trip whose drop fails is retried by an unchanged effective sync that starts no load', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        await flush()
        h.init!.resolve()
        await flush()

        loader.tripRcbs()
        expect(loader.rcbsLoaderState()).toBe('tripped')
        expect(h.dropCalls).toBe(1)
        h.dropResult = true
        loader.sync(ON)
        await flush()

        expect(h.dropCalls).toBe(2)
        expect(h.loadCalls).toBe(1)
    })

    test('T27j a trip while loading is a no-op', async () => {
        const loader = await freshLoader()
        loader.sync(ON)
        await flush()

        loader.tripRcbs()

        expect(loader.rcbsLoaderState()).toBe('loading')
        expect(h.dropCalls).toBe(0)
        h.init!.resolve()
        await flush()
        expect(loader.rcbsLoaderState()).toBe('ready')
    })
})
