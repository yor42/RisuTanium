// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const original = globalThis.structuredClone

afterEach(() => {
    globalThis.structuredClone = original
    vi.resetModules()
})

describe('safeStructuredClone uses the engine clone read when the module first ran', () => {
    it('ignores a replacement of the global installed afterwards (core-js/actual does this in main.ts)', async () => {
        const engine = vi.fn((value: unknown) => original(value))
        globalThis.structuredClone = engine as typeof structuredClone
        vi.resetModules()
        const { safeStructuredClone } = await import('./polyfill')

        const replacement = vi.fn((value: unknown) => original(value))
        globalThis.structuredClone = replacement as typeof structuredClone

        expect(safeStructuredClone({ a: [1, 2] })).toEqual({ a: [1, 2] })
        expect(engine).toHaveBeenCalledTimes(1)
        expect(replacement).not.toHaveBeenCalled()
    })

    it('still falls back to rfdc when the engine clone throws', async () => {
        globalThis.structuredClone = (() => { throw new Error('DataCloneError') }) as typeof structuredClone
        vi.resetModules()
        const { safeStructuredClone } = await import('./polyfill')
        const src = { n: 1, list: [{ k: 'v' }] }
        const out = safeStructuredClone(src)
        expect(out).toEqual(src)
        expect(out).not.toBe(src)
    })
})
