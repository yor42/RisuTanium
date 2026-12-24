// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { LuaEventMasks, LuaFactory, LuaReturn, type LuaEngine } from 'wasmoon'
import {
  installLuaTimeCap,
  LUA_MASK_COUNT,
  LUA_YIELD,
  LUA_CALL_BUDGET_MS,
  LUA_STOP_MESSAGE,
  runLuaChunk,
  settleLuaCall,
  type LuaTimeCap,
} from './luaTimeCap'

vi.setConfig({ testTimeout: 20000 })

// The same wrapper the app ships for `async()`, so a resumed step runs through the real shape.
const ASYNC_LUA = `
function async(callback)
  return function(...)
    local co = coroutine.create(callback)
    local safe, result = coroutine.resume(co, ...)
    return Promise.create(function(resolve, reject)
      local checkresult
      local step = function()
        if coroutine.status(co) == "dead" then
          local send = safe and resolve or reject
          return send(result)
        end
        safe, result = coroutine.resume(co)
        checkresult()
      end
      checkresult = function()
        if safe and result == Promise.resolve(result) then
          result:finally(step)
        else
          step()
        end
      end
      checkresult()
    end)
  end
end
`

// 60000 calls of 0.2 ms is 12000 ms of counted time: past the budget, in a bounded loop.
const RW = 'function() for i = 1, 60000 do cbs("t") end end'

let factory: LuaFactory
let clockMs = 0
let unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => { unhandled.push(reason) }

beforeAll(() => {
  factory = new LuaFactory()
})

beforeEach(() => {
  clockMs = 0
  unhandled = []
  vi.spyOn(performance, 'now').mockImplementation(() => clockMs)
  process.on('unhandledRejection', onUnhandled)
})

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

interface Built {
  engine: LuaEngine
  cap: LuaTimeCap
  onTrip: ReturnType<typeof vi.fn>
  marks: string[]
}

async function build(): Promise<Built> {
  const engine = await factory.createEngine({ injectObjects: true, enableProxy: false })
  const onTrip = vi.fn()
  const marks: string[] = []
  const cap = installLuaTimeCap(engine, { onTrip })
  // Each call costs 0.2 ms of the fake clock; `jump` moves the clock by 600 s after the current task.
  engine.global.set('cbs', (what?: string) => {
    clockMs += 0.2
    if (what === 'jump') {
      setTimeout(() => { clockMs += 600000 }, 0)
    }
  })
  engine.global.set('marker', (what?: string) => { marks.push(what ?? '1') })
  engine.global.set('sleep', (ms: number) => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), ms)))
  return { engine, cap, onTrip, marks }
}

function discard(built: Built) {
  built.engine.global.close()
  built.cap.dispose()
}

function stopped(error: unknown): boolean {
  return error instanceof Error && error.message === LUA_STOP_MESSAGE
}

// Counters increment before the delegate runs: a call on a closed state can trap inside the delegate.
function recordClosedCalls(engine: LuaEngine) {
  const counters = { closedResumes: 0, closedRemoves: 0 }
  const global = engine.global
  const newThread = global.newThread.bind(global)
  global.newThread = () => {
    const thread = newThread()
    const resume = thread.resume.bind(thread)
    thread.resume = (argCount?: number) => {
      if (thread.isClosed()) counters.closedResumes++
      return resume(argCount)
    }
    return thread
  }
  const remove = global.remove.bind(global)
  global.remove = (index: number) => {
    if (global.isClosed()) counters.closedRemoves++
    return remove(index)
  }
  return counters
}

async function drain() {
  await new Promise((resolve) => setTimeout(resolve, 20))
}

// Compatibility guard: the module keeps the two lua.h constants it needs so it imports no wasmoon value.
describe('wasmoon ABI constants', () => {
  test('K1 the module constants equal wasmoon\'s enums', () => {
    expect(LUA_MASK_COUNT).toBe(LuaEventMasks.Count)
    expect(LUA_YIELD).toBe(LuaReturn.Yield)
  })
})

describe('trip detection', () => {
  test('U-1 a runaway handler rejects with the stop and trips once', async () => {
    const { engine, cap, onTrip } = await build()
    await engine.doString(`function onInput(id) local f = ${RW} f() return 'finished' end`)
    const func = engine.global.get('onInput')
    const error = await settleLuaCall(cap, () => func('id')).then(() => undefined, (e: unknown) => e)
    expect(stopped(error)).toBe(true)
    expect(cap.tripped).toBe(true)
    await drain()
    expect(onTrip).toHaveBeenCalledTimes(1)
    discard({ engine, cap, onTrip, marks: [] })
    expect(unhandled).toEqual([])
  })

  test('U-2 a resumed async step trips', async () => {
    const { engine, cap, onTrip } = await build()
    await engine.doString(`${ASYNC_LUA}
      onInput = async(function(id) sleep(0):await() local f = ${RW} f() return 'finished' end)`)
    const func = engine.global.get('onInput')
    const error = await settleLuaCall(cap, () => func('id')).then(() => undefined, (e: unknown) => e)
    expect(stopped(error)).toBe(true)
    await drain()
    expect(onTrip).toHaveBeenCalledTimes(1)
    discard({ engine, cap, onTrip, marks: [] })
    expect(unhandled).toEqual([])
  })

  test('U-3 a runaway chunk rejects with the stop, not a wasm abort', async () => {
    const built = await build()
    const error = await runLuaChunk(built.engine, `local f = ${RW} f()`, () => built.cap.tripped)
      .then(() => undefined, (e: unknown) => e)
    // The Lua error carries the stop text with a chunk position prefix.
    expect(String(error)).toContain(LUA_STOP_MESSAGE)
    expect(String(error)).not.toMatch(/Aborted/)
    discard(built)
  })

  test('U-4 a script that swallows the stop in pcall still stops', async () => {
    const { engine, cap } = await build()
    await engine.doString(`function onInput(id)
      for k = 1, 4 do pcall(function() for i = 1, 15000 do cbs('t') end end) end
      return 'finished' end`)
    const func = engine.global.get('onInput')
    const error = await settleLuaCall(cap, () => func('id')).then(() => undefined, (e: unknown) => e)
    expect(stopped(error)).toBe(true)
    discard({ engine, cap, onTrip: vi.fn(), marks: [] })
  })

  test('U-4b after the latch a swallowed stop re-raises at the next instruction', async () => {
    const { engine, cap } = await build()
    await engine.doString(`function onInput(id)
      for k = 1, 10 do pcall(function() for i = 1, 60000 do cbs('t') end end) end
      return 'finished' end`)
    const func = engine.global.get('onInput')
    await expect(settleLuaCall(cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    // The first pcall ends within one hook interval past the budget; the nine later ones add almost nothing.
    // Without the count-1 re-arm each of them would run a further hook interval before it raised.
    expect(clockMs).toBeLessThan(LUA_CALL_BUDGET_MS + 120)
    discard({ engine, cap, onTrip: vi.fn(), marks: [] })
  })

  test('U-6 await time is not counted and stretches under the budget pass', async () => {
    const { engine, cap, onTrip } = await build()
    await engine.doString(`${ASYNC_LUA}
      onInput = async(function(id)
        for i = 1, 30000 do cbs('t') end
        cbs('jump')
        sleep(5):await()
        for i = 1, 30000 do cbs('t') end
        return 'done'
      end)`)
    const func = engine.global.get('onInput')
    expect(await settleLuaCall(cap, () => func('id'))).toBe('done')
    expect(cap.tripped).toBe(false)
    expect(onTrip).not.toHaveBeenCalled()
    discard({ engine, cap, onTrip, marks: [] })
  })

  test('U-7 exactly one callback context exists and a handler loop trips through it', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { engine, cap } = await build()
    expect(errors).not.toHaveBeenCalled()
    await engine.doString(`function onInput(id) local f = ${RW} f() end`)
    const func = engine.global.get('onInput')
    await expect(settleLuaCall(cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    discard({ engine, cap, onTrip: vi.fn(), marks: [] })
  })

  test('U-8 the main state is never raised on after the latch', async () => {
    const { engine, cap } = await build()
    await engine.doString(`function onInput(id) local f = ${RW} f() end`)
    const func = engine.global.get('onInput')
    await expect(settleLuaCall(cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    await engine.doString(`
      setmetatable(_G, { __index = function(t, k) local n = 0 for i = 1, 200000 do n = n + i end return nil end })`)
    // `get` runs the `__index` loop on the main state outside any protected call.
    expect(engine.global.get('missing')).toBeNull()
    discard({ engine, cap, onTrip: vi.fn(), marks: [] })
  })
})

describe('lifecycle', () => {
  test('U-9 the hook pointer is freed once, after the engine is closed', async () => {
    const engine = await factory.createEngine({ injectObjects: true, enableProxy: false })
    const removeFunction = vi.spyOn(engine.global.lua.module, 'removeFunction')
    const cap = installLuaTimeCap(engine, { onTrip: vi.fn() })
    engine.global.close()
    const afterClose = removeFunction.mock.calls.length
    cap.dispose()
    cap.dispose()
    expect(removeFunction.mock.calls.length).toBe(afterClose + 1)
  })

  test('U-10 the armed listener runs synchronously at the trip, before the signal handlers', async () => {
    const built = await build()
    const order: string[] = []
    built.cap.tripSignal.catch(() => order.push('signal'))
    const first = vi.fn(() => { order.push('first') })
    const second = vi.fn(() => { order.push('second') })
    const disarmFirst = built.cap.armRun(first)
    built.cap.armRun(second)
    // A disarm of a replaced listener leaves the slot with its current holder.
    disarmFirst()
    await built.engine.doString(`function onInput(id) local f = ${RW} f() end`)
    const func = built.engine.global.get('onInput')
    await expect(settleLuaCall(built.cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['second', 'signal'])
    // Arming after the trip calls the listener at once; its own disarm then clears it.
    const late = vi.fn()
    built.cap.armRun(late)()
    expect(late).toHaveBeenCalledTimes(1)
    discard(built)
  })

  test('U-10b a disarmed listener is not called at the trip', async () => {
    const built = await build()
    const listener = vi.fn()
    built.cap.armRun(listener)()
    await built.engine.doString(`function onInput(id) local f = ${RW} f() end`)
    const func = built.engine.global.get('onInput')
    await expect(settleLuaCall(built.cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    expect(listener).not.toHaveBeenCalled()
    discard(built)
  })

  test('U-14 the sync callback runs once, inside the hook, before any microtask, whether or not a run is armed', async () => {
    const engine = await factory.createEngine({ injectObjects: true, enableProxy: false })
    const order: string[] = []
    let microtaskRan = false
    let microtaskRanAtTrip: boolean | undefined
    const onTrip = vi.fn()
    const onTripSync = vi.fn(() => { order.push('sync'); microtaskRanAtTrip = microtaskRan })
    const cap = installLuaTimeCap(engine, { onTrip, onTripSync })
    engine.global.set('cbs', () => { clockMs += 0.2 })
    cap.tripSignal.catch(() => order.push('signal'))
    cap.armRun(() => { order.push('slot') })
    await engine.doString(`function onInput(id) local f = ${RW} f() end`)
    const func = engine.global.get('onInput')
    queueMicrotask(() => { microtaskRan = true })
    await expect(settleLuaCall(cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    expect(onTripSync).toHaveBeenCalledTimes(1)
    expect(microtaskRanAtTrip).toBe(false)
    expect(order.indexOf('sync')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('slot')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('sync')).toBeLessThan(order.indexOf('signal'))
    expect(order.indexOf('slot')).toBeLessThan(order.indexOf('signal'))
    await drain()
    expect(onTrip).toHaveBeenCalledTimes(1)
    // A second runaway on the cap that already tripped does not call it again.
    await expect(settleLuaCall(cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    expect(onTripSync).toHaveBeenCalledTimes(1)
    discard({ engine, cap, onTrip, marks: [] })
  })

  test('U-14b the sync callback runs at a trip with no run armed', async () => {
    const engine = await factory.createEngine({ injectObjects: true, enableProxy: false })
    const onTripSync = vi.fn()
    const cap = installLuaTimeCap(engine, { onTrip: vi.fn(), onTripSync })
    engine.global.set('cbs', () => { clockMs += 0.2 })
    await engine.doString(`function onInput(id) local f = ${RW} f() end`)
    const func = engine.global.get('onInput')
    await expect(settleLuaCall(cap, () => func('id'))).rejects.toThrow(LUA_STOP_MESSAGE)
    expect(onTripSync).toHaveBeenCalledTimes(1)
    discard({ engine, cap, onTrip: vi.fn(), marks: [] })
  })

  test('the budget is the plan value', () => {
    expect(LUA_CALL_BUDGET_MS).toBe(10000)
  })
})

describe('runLuaChunk', () => {
  const CASES: Record<string, string> = {
    plain: 'x = 1 + 1',
    awaitOk: 'local v = Promise.resolve(5):await() y = v',
    awaitRej: "local v = Promise.create(function(_, rej) rej('boom') end):await()",
    runtimeErr: 'local t = nil; return t.x',
    syntaxErr: 'local = 1',
    topYield: 'coroutine.yield(5) z = 3',
    returnsTable: 'return { a = 1 }',
  }

  test.each(Object.keys(CASES))('U-11 %s: doString and runLuaChunk agree on outcome and globals', async (name) => {
    const a = await factory.createEngine({ injectObjects: true, enableProxy: false })
    const b = await factory.createEngine({ injectObjects: true, enableProxy: false })
    const outcome = (error: unknown) => `err ${error instanceof Error ? error.message : String(error)}`
    const ra = await a.doString(CASES[name]).then(() => 'ok', outcome)
    const rb = await runLuaChunk(b, CASES[name], () => false).then(() => 'ok', outcome)
    expect(rb).toBe(ra)
    const globals = (e: LuaEngine) => JSON.stringify([e.global.get('x'), e.global.get('y'), e.global.get('z')])
    expect(globals(b)).toBe(globals(a))
    a.global.close()
    b.global.close()
  })

  test('U-12 a stopped flag set in a JS call ends the chunk before its next line', async () => {
    const built = await build()
    let flag = false
    built.engine.global.set('setStopped', () => { flag = true })
    const error = await runLuaChunk(
      built.engine,
      "setStopped() local v = Promise.resolve(1):await() marker('after')",
      () => flag,
    ).then(() => undefined, (e: unknown) => e)
    expect(stopped(error)).toBe(true)
    expect(built.marks).toEqual([])
    discard(built)
  })

  test('U-12b a sibling trip in the same drain as the awaited value ends the chunk (Lua only)', async () => {
    const built = await build()
    const error = await runLuaChunk(
      built.engine,
      `local p = Promise.resolve(1)
       Promise.resolve(1):next(${RW}):catch(function() end)
       local v = p:await()
       marker('after')`,
      () => built.cap.tripped,
    ).then(() => undefined, (e: unknown) => e)
    expect(built.cap.tripped).toBe(true)
    expect(stopped(error)).toBe(true)
    expect(built.marks).toEqual([])
    discard(built)
  })

  test('U-13 a chunk awaiting a closed engine never resumes or removes on it', async () => {
    const built = await build()
    const counters = recordClosedCalls(built.engine)
    let settle!: (value: number) => void
    built.engine.global.set('later', () => new Promise<number>((resolve) => { settle = resolve }))
    const loop = runLuaChunk(built.engine, 'local v = later():await() marker("after")', () => built.cap.tripped)
    const outcome = loop.then(() => undefined, (e: unknown) => e)
    discard(built)
    const second = await factory.createEngine({ injectObjects: true, enableProxy: false })
    await second.doString("t = {} for i = 1, 2000 do t[i] = tostring(i) .. 'x' end")
    settle(7)
    expect(stopped(await outcome)).toBe(true)
    await drain()
    expect(counters).toEqual({ closedResumes: 0, closedRemoves: 0 })
    expect(built.marks).toEqual([])
    await expect(second.doString('local s = 0 for i = 1, #t do s = s + #t[i] end return s')).resolves.toBe(8893)
    expect(unhandled).toEqual([])
    second.global.close()
  })
})
