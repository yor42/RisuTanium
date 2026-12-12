import { describe, expect, test, vi } from 'vitest'
import { asError, createChunkLoader } from './chunkLoader'

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
}

// Compatibility guard: the loader is new, so there is no base behaviour to fail against.
describe('chunk loader', () => {
    test('concurrent callers share one in-flight attempt', async () => {
        const gate = deferred<{ n: number }>()
        const thunk = vi.fn(() => gate.promise)
        const loader = createChunkLoader(thunk)
        const first = loader.load()
        const second = loader.load()
        expect(thunk).toHaveBeenCalledTimes(1)
        expect(loader.peek()).toBeNull()
        const module = { n: 1 }
        gate.resolve(module)
        expect(await first).toBe(module)
        expect(await second).toBe(module)
    })

    test('a rejection reaches every waiter, is not cached, and the next load imports again', async () => {
        const gate = deferred<{ n: number }>()
        const thunk = vi.fn<() => Promise<{ n: number }>>().mockReturnValueOnce(gate.promise)
        const loader = createChunkLoader(thunk)
        const first = loader.load()
        const second = loader.load()
        const failure = new Error('chunk failed')
        gate.reject(failure)
        await expect(first).rejects.toBe(failure)
        await expect(second).rejects.toBe(failure)
        expect(loader.peek()).toBeNull()
        const module = { n: 2 }
        thunk.mockResolvedValueOnce(module)
        expect(await loader.load()).toBe(module)
        expect(thunk).toHaveBeenCalledTimes(2)
    })

    test('a success is kept: peek returns it and later loads never call the thunk again', async () => {
        const module = { n: 3 }
        const thunk = vi.fn(async () => module)
        const loader = createChunkLoader(thunk)
        expect(await loader.load()).toBe(module)
        expect(loader.peek()).toBe(module)
        expect(await loader.load()).toBe(module)
        expect(thunk).toHaveBeenCalledTimes(1)
    })

    test('a thunk that throws synchronously is a rejected load and the next load calls it again', async () => {
        const failure = new Error('sync')
        const thunk = vi.fn<() => Promise<{ n: number }>>().mockImplementationOnce(() => { throw failure })
        const loader = createChunkLoader(thunk)
        await expect(loader.load()).rejects.toBe(failure)
        expect(loader.peek()).toBeNull()
        const module = { n: 4 }
        thunk.mockResolvedValueOnce(module)
        expect(await loader.load()).toBe(module)
        expect(thunk).toHaveBeenCalledTimes(2)
    })

    test('a failed attempt reports once however many callers wait, and a later failed attempt reports again', async () => {
        const first = deferred<{ n: number }>()
        const thunk = vi.fn<() => Promise<{ n: number }>>().mockReturnValueOnce(first.promise)
        const loader = createChunkLoader(thunk)
        const report = vi.fn()
        const quiet = loader.load()
        const a = loader.load(report)
        const b = loader.load(report)
        const failure = new Error('one')
        first.reject(failure)
        await expect(a).rejects.toBe(failure)
        await expect(b).rejects.toBe(failure)
        await expect(quiet).rejects.toBe(failure)
        expect(report).toHaveBeenCalledTimes(1)
        expect(report).toHaveBeenCalledWith(failure)

        const second = deferred<{ n: number }>()
        thunk.mockReturnValueOnce(second.promise)
        const again = loader.load(report)
        const failure2 = new Error('two')
        second.reject(failure2)
        await expect(again).rejects.toBe(failure2)
        expect(report).toHaveBeenCalledTimes(2)
        expect(report).toHaveBeenLastCalledWith(failure2)
    })

    test('asError keeps an Error and wraps anything else', () => {
        const error = new Error('x')
        expect(asError(error)).toBe(error)
        expect(asError('plain').message).toBe('plain')
    })
})
