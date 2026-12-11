/**
 * The page side of the exit record's call marks: the kind table the host validates against, the heap fields, the call
 * ordinal, and the rule that off Android (no host object) nothing is called and the heap is never read.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Mark = { call: number, kind: number, used: number, limit: number }

let marks: Mark[]
let mod: typeof import('./exitMarks')

function installHost(mark?: (call: number, kind: number, used: number, limit: number) => unknown): void {
    vi.stubGlobal('__risuTaniumExitMarks', {
        mark(call: number, kind: number, used: number, limit: number) {
            marks.push({ call, kind, used, limit })
            return mark?.(call, kind, used, limit)
        },
    })
}

function installHeap(memory: unknown): void {
    vi.stubGlobal('performance', { memory })
}

beforeEach(async () => {
    marks = []
    vi.resetModules()
    mod = await import('./exitMarks')
    installHeap({ usedJSHeapSize: 1000, jsHeapSizeLimit: 4000 })
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('the kind table', () => {
    test('a start is kind 0 and each end maps to the code the host validates', () => {
        installHost()
        const call = mod.markScriptStart()
        const ends = ['ran', 'stopped', 'time-cap', 'memory-cap', 'lua-error', 'bad-result', 'unavailable'] as const
        for (const end of ends) {
            mod.markScriptEnd(call, end)
        }
        expect(marks.map((mark) => mark.kind)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
        expect(new Set(marks.map((mark) => mark.call))).toEqual(new Set([call]))
    })

    test('a stop before the start is kind 8 with call 0', () => {
        installHost()
        mod.markScriptEnd(0, 'stopped-unstarted')
        expect(marks).toEqual([{ call: 0, kind: 8, used: 1000, limit: 4000 }])
    })

    test('ordinals count up from 1 and each start returns its own', () => {
        installHost()
        expect([mod.markScriptStart(), mod.markScriptStart(), mod.markScriptStart()]).toEqual([1, 2, 3])
        expect(marks.map((mark) => mark.call)).toEqual([1, 2, 3])
    })
})

describe('the heap fields', () => {
    test.each([
        ['no memory object', undefined],
        ['a null memory object', null],
        ['non-number fields', { usedJSHeapSize: '5', jsHeapSizeLimit: null }],
        ['NaN and Infinity', { usedJSHeapSize: NaN, jsHeapSizeLimit: Infinity }],
    ])('%s is sent as -1', (_label, memory) => {
        installHost()
        installHeap(memory)
        mod.markScriptStart()
        expect(marks).toEqual([{ call: 1, kind: 0, used: -1, limit: -1 }])
    })

    test('one missing field does not hide the other', () => {
        installHost()
        installHeap({ jsHeapSizeLimit: 4000 })
        mod.markScriptStart()
        expect(marks[0]).toMatchObject({ used: -1, limit: 4000 })
    })
})

describe('without or with a failing host', () => {
    test('with no host object nothing throws and the heap getter is never accessed', () => {
        const getter = vi.fn(() => ({ usedJSHeapSize: 1, jsHeapSizeLimit: 2 }))
        vi.stubGlobal('performance', { get memory() { return getter() } })
        expect(mod.markScriptStart()).toBe(1)
        mod.markScriptEnd(1, 'ran')
        mod.markScriptEnd(0, 'stopped-unstarted')
        expect(getter).not.toHaveBeenCalled()
    })

    test('an object without a mark function is not a host', () => {
        const getter = vi.fn(() => ({ usedJSHeapSize: 1, jsHeapSizeLimit: 2 }))
        vi.stubGlobal('performance', { get memory() { return getter() } })
        vi.stubGlobal('__risuTaniumExitMarks', { mark: 'nope' })
        expect(() => mod.markScriptStart()).not.toThrow()
        expect(getter).not.toHaveBeenCalled()
    })

    test('a throwing mark is swallowed and the ordinal still advances', () => {
        installHost(() => { throw new Error('bridge gone') })
        expect(() => mod.markScriptEnd(1, 'ran')).not.toThrow()
        expect(mod.markScriptStart()).toBe(1)
        expect(mod.markScriptStart()).toBe(2)
    })

    test('a throwing heap getter is swallowed', () => {
        installHost()
        vi.stubGlobal('performance', { get memory(): never { throw new Error('no heap') } })
        expect(() => mod.markScriptStart()).not.toThrow()
    })
})
