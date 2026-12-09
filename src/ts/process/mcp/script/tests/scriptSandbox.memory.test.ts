// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { LuaFactory } from 'wasmoon'
import { describe, expect, test } from 'vitest'
import {
    blockClass,
    growthRefusal,
    installBoundedAllocator,
    runSandbox,
    type AllocatorGlobal,
    type AllocatorLua,
    type MemoryReport,
    type SandboxTestOptions,
    type WorkerReply,
} from '../scriptSandbox'
import { CHURN, CHURN_BODY, CONCAT_2GIB, CORPUS, COUNT, MIB, STAIR, request } from './luaFixtures'

const GLUE = fileURLToPath(import.meta.resolve('wasmoon/dist/glue.wasm'))
const SLOW = 60_000
const BOUNDS = { heapBytes: 32 * MIB, linearBytes: 128 * MIB }

async function measured(source: string, caps: Partial<ReturnType<typeof request>['caps']> = {}): Promise<{ reply: WorkerReply; memory: MemoryReport }> {
    let memory: MemoryReport | null = null
    const reply = await runSandbox(GLUE, request(source, {}, undefined, caps), { onMemory: (report) => { memory = report } })
    if (memory === null) {
        throw new Error('no memory report')
    }
    return { reply, memory }
}

describe('A4 what the bounds do to a script', () => {
    test('an uncaught 40 MiB string.rep is a memory failure', async () => {
        const { reply } = await measured(`return #string.rep('x', 40*1024*1024)`)
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
    }, SLOW)

    test('an uncaught table growth is a memory failure', async () => {
        const { reply } = await measured(`local t = {} for i = 1, 1e8 do t[i] = i end return #t`)
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
    }, SLOW)

    test('an uncaught .. doubling is a memory failure', async () => {
        const { reply } = await measured(`local s = 'x' while true do s = s .. s end`)
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
    }, SLOW)

    test('one multi-operand .. request of more than 2 GiB is refused by the heap bound', async () => {
        const { reply, memory } = await measured(CONCAT_2GIB)
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
        expect(memory.refusedHeap).toBeGreaterThanOrEqual(1)
    }, 60_000)

    test('a pcall around the refused request survives and the script goes on', async () => {
        const { reply } = await measured(`local ok, e = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(e)`)
        expect(reply).toEqual({ type: 'done', text: 'survived:false:not enough memory', cut: false })
    }, SLOW)

    test('a pcall around a table growth lets the script return', async () => {
        const { reply } = await measured(`local ok = pcall(function() local t = {} for i = 1, 1e8 do t[i] = i end end) return 'after'`)
        expect(reply).toEqual({ type: 'done', text: 'after', cut: false })
    }, SLOW)

    test.each([[12, true], [15, true], [16, false]])('string.rep of %i MiB finishes: %s', async (size, finishes) => {
        const { reply } = await measured(`return #string.rep('x', ${size}*1024*1024)`)
        expect(reply.type === 'done').toBe(finishes)
    }, SLOW)

    test('error with the memory message is reported as a memory failure', async () => {
        const { reply } = await measured(`error('not enough memory', 0)`)
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
    }, SLOW)

    test.each(CORPUS)('(a) the corpus script "%s" finishes with no refusal by the linear bound', async (_name, source) => {
        const { reply, memory } = await measured(source)
        expect(reply.type).toBe('done')
        expect(memory.refusedLinear).toBe(0)
        expect(memory.linearBytes).toBeLessThanOrEqual(96 * MIB)
    }, SLOW)

    // The 16 MiB class of one 8 MiB `rep` at about 25 MiB of linear memory decides this, not collector state.
    test('(b) churn with a 36 MiB linear bound ends in a memory failure the linear bound caused', async () => {
        const { reply, memory } = await measured(CHURN, { linearBytes: 36 * MIB })
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
        expect(memory.refusedLinear).toBeGreaterThanOrEqual(1)
        expect(memory.linearBytes).toBeLessThanOrEqual(36 * MIB)
    }, SLOW)

    // Linear memory only grows, so a refused class stays refused for the rest of the call.
    test('(c) after a caught refusal the script can finish, but the same request stays refused', async () => {
        const caps = { linearBytes: 36 * MIB }
        const kept = await measured(`local ok = pcall(function() ${CHURN_BODY} end) return 'kept'`, caps)
        expect(kept.reply).toEqual({ type: 'done', text: 'kept', cut: false })
        const again = await measured(`local ok = pcall(function() ${CHURN_BODY} end) return #string.rep('y', 8*1024*1024)`, caps)
        expect(again.reply).toMatchObject({ type: 'fail', kind: 'memory' })
    }, SLOW)

    // A compatibility guard for the ceiling: it does not assert which bound ended the run.
    test('(d) the staircase ends in a memory failure within the linear bound', async () => {
        const { reply, memory } = await measured(STAIR)
        expect(reply).toMatchObject({ type: 'fail', kind: 'memory' })
        expect(memory.linearBytes).toBeLessThanOrEqual(128 * MIB)
    }, SLOW)
})

describe('A5 the allocator and the engine', () => {
    test('(a) the count is seeded and stays in Lua sizes', async () => {
        const factory = new LuaFactory(GLUE)
        const engine = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
        const lua = engine.global.lua
        const L = engine.global.address
        const stats = installBoundedAllocator(lua, engine.global, BOUNDS)
        expect(stats).not.toBeNull()
        expect(lua.luaL_loadbufferx(L, COUNT, COUNT.length, '=count', 't')).toBe(0)
        expect(lua.lua_pcallk(L, 0, 1, 0, 0, null)).toBe(0)
        const luaBytes = lua.lua_tonumberx(L, -1, null) * 1024
        expect(stats?.used).toBe(luaBytes)
    })

    test('(b) an allocator the state does not report gives null', () => {
        const lua: AllocatorLua = {
            module: { addFunction: () => 7, HEAPU8: { buffer: { byteLength: 0 } }, _realloc: () => 0, _free: () => undefined },
            lua_setallocf: () => undefined,
            lua_getallocf: () => 0,
        }
        expect(installBoundedAllocator(lua, { address: 1, getMemoryUsed: () => 0 }, BOUNDS)).toBeNull()
    })

    test('(c) a null installer result ends the call before any user code', async () => {
        let saved: AllocatorGlobal & { get(name: string): unknown } | null = null
        const opts: SandboxTestOptions = {
            installAllocator: (_lua, global) => {
                saved = global as typeof saved
                return null
            },
        }
        const reply = await runSandbox(GLUE, request('ran = true return 1'), opts)
        expect(reply).toMatchObject({ type: 'fail', kind: 'unavailable' })
        expect(saved).not.toBeNull()
        // wasmoon reads a Lua nil as null.
        expect(saved?.get('ran') ?? null).toBeNull()
    })

    test('(d) no block of 4 KiB or more exists before the allocator is swapped in', async () => {
        const factory = new LuaFactory(GLUE)
        const lua = await factory.getLuaModule()
        const original = lua.module._realloc
        let largest = 0
        let calls = 0
        lua.module._realloc = (ptr, size) => {
            calls++
            largest = Math.max(largest, size)
            return original(ptr, size)
        }
        try {
            await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
        } finally {
            lua.module._realloc = original
        }
        expect(calls).toBeGreaterThan(0)
        expect(largest).toBeLessThan(4096)
    })

    test('(e) the refusal counts of one call do not carry into the next', async () => {
        const first = await measured(`local ok = pcall(string.rep, 'x', 40*1024*1024) return 'first'`)
        expect(first.memory.refusedHeap).toBeGreaterThan(0)
        const second = await measured('return 1')
        expect(second.memory.refusedHeap).toBe(0)
    }, SLOW)
})

describe('A14 the size classes and the refusal rule', () => {
    test.each([
        [1, 1], [4095, 4095], [4096, 4096], [4097, 8192], [5000, 8192], [8192, 8192], [8193, 16384],
        [16 * MIB, 16 * MIB], [16 * MIB + 1, 32 * MIB], [32 * MIB - 1, 32 * MIB], [32 * MIB, 32 * MIB],
    ])('(1) blockClass(%i) is %i, never below its input and a power of two from 4 KiB', (n, expected) => {
        const size = blockClass(n)
        expect(size).toBe(expected)
        expect(size).toBeGreaterThanOrEqual(n)
        if (n >= 4096) {
            expect(size & (size - 1)).toBe(0)
        }
    })

    test.each([
        [0, 32 * MIB, 32 * MIB, 95 * MIB, null],
        [0, 32 * MIB, 32 * MIB, 95 * MIB + 65536, 'linear'],
        [0, 16 * MIB + 1, 16 * MIB + 1, 96 * MIB, 'linear'],
        [0, 64, 64, 106 * MIB, null],
        [0, 64, 64, 107 * MIB, 'linear'],
        [0, MIB, MIB, 120 * MIB, 'linear'],
        [0, 32 * MIB, 32 * MIB, 16 * MIB, null],
        [32 * MIB - 2, 3, 3, 16 * MIB, 'heap'],
        [0, 32 * MIB + 1, 32 * MIB + 1, 16 * MIB, 'heap'],
    ])('(2) growthRefusal(%i, %i, %i, %i) is %s', (used, delta, nsize, linear, expected) => {
        expect(growthRefusal(used, delta, nsize, linear, BOUNDS)).toBe(expected)
    })

    test('(2) a fresh 16 MiB + 1 block is first refused at 95.0625 MiB of linear memory', () => {
        let first = -1
        for (let linear = 16 * MIB; linear <= 128 * MIB; linear += 65536) {
            if (growthRefusal(0, 0, 16 * MIB + 1, linear, BOUNDS) === 'linear') {
                first = linear
                break
            }
        }
        expect(first).toBe(95 * MIB + 65536)
    })

    test('(3) a refusal at one size and request is also a refusal at any larger size and request', () => {
        const sizes: number[] = []
        for (let m = 16; m <= 128; m++) {
            sizes.push(m * MIB)
        }
        const requests = [64, 4096, 5000, MIB, 8 * MIB + 1, 16 * MIB + 1]
        let refusedCells = 0
        for (const b of sizes) {
            for (const n of requests) {
                if (growthRefusal(0, 0, n, b, BOUNDS) !== 'linear') {
                    continue
                }
                refusedCells++
                for (const b2 of sizes) {
                    for (const n2 of requests) {
                        if (b2 >= b && n2 >= n) {
                            expect(growthRefusal(0, 0, n2, b2, BOUNDS)).toBe('linear')
                        }
                    }
                }
            }
        }
        expect(refusedCells).toBeGreaterThan(0)
    })

    interface Stub {
        fn: (ud: number, ptr: number, osize: number, nsize: number) => number
        calls: Array<[string, number, number?]>
        stats: NonNullable<ReturnType<typeof installBoundedAllocator>>
    }

    function stubAllocator(linear: number, seed: number): Stub {
        const calls: Stub['calls'] = []
        let captured: Stub['fn'] | null = null
        const lua: AllocatorLua = {
            module: {
                addFunction: (fn) => {
                    captured = fn
                    return 7
                },
                HEAPU8: { buffer: { byteLength: linear } },
                _realloc: (ptr, size) => {
                    calls.push(['realloc', ptr, size])
                    return 8192
                },
                _free: (ptr) => {
                    calls.push(['free', ptr])
                },
            },
            lua_setallocf: () => undefined,
            lua_getallocf: () => 7,
        }
        const stats = installBoundedAllocator(lua, { address: 1, getMemoryUsed: () => seed }, BOUNDS)
        if (stats === null || captured === null) {
            throw new Error('installer failed')
        }
        return { fn: captured, calls, stats }
    }

    test('(4) a fresh 16 MiB + 1 block at 96 MiB is refused without asking dlmalloc', () => {
        const { fn, calls, stats } = stubAllocator(96 * MIB, 0)
        expect(fn(0, 0, 4, 16 * MIB + 1)).toBe(0)
        expect(stats.refusedLinear).toBe(1)
        expect(calls).toEqual([])
    })

    test('(4) a fresh 5000 byte block is allocated as an 8192 byte class and counted as 5000', () => {
        const { fn, calls, stats } = stubAllocator(16 * MIB, 0)
        expect(fn(0, 0, 4, 5000)).toBe(8192)
        expect(calls).toEqual([['realloc', 0, 8192]])
        expect(stats.used).toBe(5000)
    })

    test('(4) a fresh 3 byte block counts as 3, not as its type tag', () => {
        const { fn, calls, stats } = stubAllocator(16 * MIB, 32 * MIB - 2)
        expect(fn(0, 0, 4, 3)).toBe(0)
        expect(stats.refusedHeap).toBe(1)
        expect(calls).toEqual([])
    })

    test('(4) a request of 2 GiB or more, passed as a negative i32, is a growth the heap rule refuses', () => {
        const { fn, calls, stats } = stubAllocator(16 * MIB, 0)
        expect(fn(0, 0, 4, -2147483631)).toBe(0)
        expect(stats.refusedHeap).toBe(1)
        expect(calls).toEqual([])
    })

    test('(4) a shrink near the linear bound is granted and a free releases the block', () => {
        const { fn, calls, stats } = stubAllocator(127 * MIB, 20 * MIB)
        expect(fn(0, 8192, 10000, 5000)).toBe(8192)
        expect(stats.used).toBe(20 * MIB - 5000)
        expect(fn(0, 8192, 5000, 0)).toBe(0)
        expect(stats.used).toBe(20 * MIB - 10000)
        expect(calls).toEqual([['realloc', 8192, 8192], ['free', 8192]])
    })
})
