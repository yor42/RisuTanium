// @vitest-environment node

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { LuaEngine } from 'wasmoon'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { character, triggerscript } from '../storage/database.svelte'

vi.mock('../parser/parser.svelte', () => ({
  hasher: vi.fn(),
  risuChatParser: vi.fn(),
}))

vi.mock('../alert', () => ({
  alertConfirm: vi.fn(),
  alertError: vi.fn(),
  alertInput: vi.fn(),
  alertNormal: vi.fn(),
  alertSelect: vi.fn(),
  alertToast: vi.fn(),
}))

vi.mock('../globalApi.svelte', () => ({ fetchNative: vi.fn(), readImage: vi.fn() }))
vi.mock('../tokenizer', () => ({ tokenize: vi.fn() }))
vi.mock('../util', () => ({
  asBuffer: vi.fn(),
  getPersonaPrompt: vi.fn(),
  getUserIcon: vi.fn(),
  getUserName: vi.fn(),
}))

vi.mock('../storage/database.svelte', () => ({
  getCurrentCharacter: vi.fn(() => ({})),
  getCurrentChat: vi.fn(() => ({ message: [] })),
  getDatabase: vi.fn(() => ({ characters: [] })),
  setDatabase: vi.fn(),
}))

vi.mock('../stores.svelte', () => ({
  DBState: { db: {} },
  ReloadChatPointer: { update: vi.fn() },
  ReloadGUIPointer: { update: vi.fn() },
  selectedCharID: { subscribe: (run: (value: number) => void) => (run(0), () => undefined) },
}))

vi.mock('./modules', () => ({
  getModuleLorebooks: vi.fn(() => []),
  getModuleTriggers: vi.fn(() => []),
}))

vi.mock('./files/inlays', () => ({ getInlayAsset: vi.fn(), writeInlayImage: vi.fn() }))
vi.mock('./lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn() }))
vi.mock('./memory/hypamemory', () => ({ HypaProcesser: vi.fn() }))
vi.mock('./request/request', () => ({ requestChatData: vi.fn() }))
vi.mock('./stableDiff', () => ({ generateAIImage: vi.fn() }))

const createdEngines = vi.hoisted((): LuaEngine[] => [])
// `constructed` counts factories that finished their constructor; `failNext` makes the next construction throw,
// so the factory build fails before any glue runs; `failCreateNext` makes the next createEngine reject before an
// engine exists, as a rejected wasm allocation would.
const factoryControl = vi.hoisted(() => ({ constructed: 0, failNext: false, failCreateNext: false }))
vi.mock('wasmoon', async (importOriginal) => {
  const wasmoon = await importOriginal<typeof import('wasmoon')>()
  class RecordingLuaFactory extends wasmoon.LuaFactory {
    constructor(...args: ConstructorParameters<typeof wasmoon.LuaFactory>) {
      if (factoryControl.failNext) {
        factoryControl.failNext = false
        throw new Error('synthetic wasm load failure')
      }
      super(...args)
      factoryControl.constructed++
    }

    async createEngine(...args: Parameters<InstanceType<typeof wasmoon.LuaFactory>['createEngine']>) {
      if (factoryControl.failCreateNext) {
        factoryControl.failCreateNext = false
        throw new Error('synthetic createEngine failure')
      }
      const engine = await super.createEngine(...args)
      createdEngines.push(engine)
      return engine
    }
  }
  return { ...wasmoon, LuaFactory: RecordingLuaFactory }
})

// `reads` counts reads of the runtime module's `LuaFactory` export, which `makeLuaFactory` makes right after its
// dynamic import; `failRead` makes the next read throw, as a failed chunk fetch rejects the import. The mock persists
// across `vi.resetModules()`, so `actual` is the first-loaded runtime module for the whole file.
const runtimeControl = vi.hoisted(() => ({ reads: 0, failRead: false }))
vi.mock('./luaRuntime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./luaRuntime')>()
  return {
    get LuaFactory() {
      runtimeControl.reads++
      if (runtimeControl.failRead) {
        runtimeControl.failRead = false
        throw new Error('synthetic chunk load failure')
      }
      return actual.LuaFactory
    },
  }
})

// The long budget covers only the module reload and wasm load of the hook; a test
// body that stalls (a lock that never releases) surfaces at the shorter test budget.
const RELOAD_HOOK_TIMEOUT = 60000
vi.setConfig({ testTimeout: 20000 })

let scriptings: typeof import('./scriptings')
let requestChatData: typeof import('./request/request').requestChatData
let jsonLua = ''

beforeEach(async () => {
  if (!jsonLua) {
    jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  }
  vi.resetModules()
  createdEngines.length = 0
  factoryControl.constructed = 0
  factoryControl.failNext = false
  factoryControl.failCreateNext = false
  runtimeControl.reads = 0
  runtimeControl.failRead = false
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  scriptings = await import('./scriptings')
  requestChatData = (await import('./request/request')).requestChatData
  vi.mocked(requestChatData).mockReset()
  // The alert mock persists across the reload, so its calls are cleared per test.
  vi.mocked((await import('../alert')).alertToast).mockReset()
  // Silences the init log lines of each engine.
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
}, RELOAD_HOOK_TIMEOUT)

function floorValue(): number {
  const floor = scriptings.LUA_ENGINES_PER_MODE_FLOOR
  expect(Number.isInteger(floor) && floor >= 2 && floor % 2 === 0).toBe(true)
  return floor
}

// `n` counts the calls an engine's globals have seen; `tag k` makes the code
// distinct per test and per script.
function counter(mode: string, tag: string): string {
  return `function ${mode}(id) n = (n or 0) + 1 return n end -- ${tag}`
}

function run(mode: string, code: string, liveScripts?: number) {
  return scriptings.runScripted(code, {
    char: {} as never,
    chat: { message: [] } as never,
    setVar: () => false,
    getVar: () => 'null',
    mode,
    liveScripts,
  })
}

function openEngines(): LuaEngine[] {
  return createdEngines.filter((engine) => !engine.global.isClosed())
}

function closedIndexes(): number[] {
  return createdEngines.flatMap((engine, i) => (engine.global.isClosed() ? [i] : []))
}

function deferred<T>() {
  let resolveFn!: (value: T) => void
  const promise = new Promise<T>((res) => { resolveFn = res })
  return { promise, resolve: resolveFn }
}

describe('two scripts in one mode (A7)', () => {
  test('T4.1 each script keeps its own globals when the mode alternates', async () => {
    const mode = 'probe_persist_t41'
    const a = counter(mode, 'T4.1 A')
    const b = `function ${mode}(id) return -1 end -- T4.1 B`
    expect((await run(mode, a)).res).toBe(1)
    expect((await run(mode, b)).res).toBe(-1)
    expect((await run(mode, a)).res).toBe(2)
  })

  test('T4.2 alternating A and B creates one engine each', async () => {
    const mode = 'probe_persist_t42'
    const a = counter(mode, 'T4.2 A')
    const b = counter(mode, 'T4.2 B')
    await run(mode, a)
    await run(mode, b)
    await run(mode, a)
    await run(mode, b)
    expect(createdEngines.length).toBe(2)
  })

  test('T4.3 compat: a single script keeps one engine and a changed script runs the new code', async () => {
    const mode = 'probe_persist_t43'
    const a = counter(mode, 'T4.3 A')
    await run(mode, a)
    await run(mode, a)
    expect((await run(mode, a)).res).toBe(3)
    expect(createdEngines.length).toBe(1)
    const changed = `function ${mode}(id) return 'changed' end -- T4.3 A2`
    expect((await run(mode, changed)).res).toBe('changed')
    expect((await run(mode, changed)).res).toBe('changed')
    expect(createdEngines.length).toBe(2)
  })

  test('T4.4 compat: calls of one mode stay serialized across scripts', async () => {
    const hold = deferred<{ type: 'success'; result: string }>()
    vi.mocked(requestChatData).mockImplementationOnce(() => hold.promise as never)
    const heldCode = 'onStart = async(function(id) simpleLLM(id, "p"):await() return 1 end) -- T4.4 A'
    const otherCode = 'function onStart(id) return 2 end -- T4.4 B'
    const args = {
      char: {} as never,
      chat: { message: [] } as never,
      setVar: () => false,
      getVar: () => 'null',
      lowLevelAccess: true,
      mode: 'start',
    }
    const first = scriptings.runScripted(heldCode, args)
    await vi.waitFor(() => expect(requestChatData).toHaveBeenCalledTimes(1))
    const second = scriptings.runScripted(otherCode, args)
    await new Promise((res) => setTimeout(res, 50))
    // B waits for A: its engine is not even created while A is in flight.
    expect(createdEngines.length).toBe(1)
    hold.resolve({ type: 'success', result: 'r' })
    expect((await first).res).toBe(1)
    expect((await second).res).toBe(2)
    expect(createdEngines.length).toBe(2)
  })
})

describe('engine cap', () => {
  test('T4.5 past the floor with no hint the least recently used engine closes', async () => {
    const floor = floorValue()
    const mode = 'probe_cap_t45'
    for (let k = 0; k <= floor; k++) {
      await run(mode, counter(mode, `T4.5 ${k}`))
    }
    expect(createdEngines.length).toBe(floor + 1)
    expect(closedIndexes()).toEqual([0])
    await run(mode, counter(mode, 'T4.5 0'))
    expect(createdEngines.length).toBe(floor + 2)
    expect(createdEngines[floor + 1].global.get('n')).toBe(1)
  })

  test('T4.6 a touched engine survives the trim', async () => {
    const floor = floorValue()
    const mode = 'probe_cap_t46'
    for (let k = 0; k < floor; k++) {
      await run(mode, counter(mode, `T4.6 ${k}`))
    }
    await run(mode, counter(mode, 'T4.6 0'))
    await run(mode, counter(mode, `T4.6 ${floor}`))
    expect(closedIndexes()).toEqual([1])
    expect(createdEngines[0].global.isClosed()).toBe(false)
  })

  test('T4.7 compat: an engine with a call in flight is never closed by a later insert', async () => {
    const floor = floorValue()
    const hold = deferred<{ type: 'success'; result: string }>()
    vi.mocked(requestChatData).mockImplementationOnce(() => hold.promise as never)
    const args = {
      char: {} as never,
      chat: { message: [] } as never,
      setVar: () => false,
      getVar: () => 'null',
      lowLevelAccess: true,
      mode: 'start',
    }
    const held = scriptings.runScripted(
      'onStart = async(function(id) simpleLLM(id, "p"):await() return 1 end) -- T4.7 X',
      args,
    )
    await vi.waitFor(() => expect(requestChatData).toHaveBeenCalledTimes(1))
    const others = Array.from({ length: floor }, (_, k) =>
      scriptings.runScripted(`function onStart(id) return ${k} end -- T4.7 ${k}`, args))
    await new Promise((res) => setTimeout(res, 50))
    expect(createdEngines[0].global.isClosed()).toBe(false)
    hold.resolve({ type: 'success', result: 'r' })
    expect((await held).res).toBe(1)
    await Promise.all(others)
  })

  test('T4.12a OL-1: two setups above the cap recreate engines on every rotation', async () => {
    const floor = floorValue()
    const h = floor / 2
    const mode = 'probe_cap_t412a'
    const live = h + 1
    const x = Array.from({ length: h + 1 }, (_, k) => counter(mode, `T4.12a X${k}`))
    const y = Array.from({ length: h + 1 }, (_, k) => counter(mode, `T4.12a Y${k}`))
    const rotation = async () => {
      for (const code of x) await run(mode, code, live)
      for (const code of y) await run(mode, code, live)
    }
    await rotation()
    for (let r = 0; r < 3; r++) {
      const before = createdEngines.length
      await rotation()
      expect(createdEngines.length - before).toBe(2 * (h + 1))
    }
  })

  test('T4.12b two setups that fit the cap together keep every engine', async () => {
    const floor = floorValue()
    const h = floor / 2
    const mode = 'probe_cap_t412b'
    const live = h + 1
    const x = Array.from({ length: h }, (_, k) => counter(mode, `T4.12b X${k}`))
    const y = Array.from({ length: h }, (_, k) => counter(mode, `T4.12b Y${k}`))
    const rotation = async () => {
      for (const code of x) await run(mode, code, live)
      for (const code of y) await run(mode, code, live)
    }
    await rotation()
    for (let r = 0; r < 3; r++) {
      const before = createdEngines.length
      await rotation()
      expect(createdEngines.length - before).toBe(0)
    }
  })

  test('T4.13 the cap follows the inserting call: raised by a hint, trimmed oldest first on insert only', async () => {
    const floor = floorValue()
    const mode = 'probe_cap_t413'
    const n = floor + 4
    for (let k = 0; k < n; k++) {
      await run(mode, counter(mode, `T4.13 ${k}`), n)
    }
    expect(closedIndexes()).toEqual([])
    // A hit never trims, even with a smaller hint.
    await run(mode, counter(mode, `T4.13 ${n - 1}`), 1)
    expect(closedIndexes()).toEqual([])
    expect(createdEngines.length).toBe(n)
    // An insert trims to max(floor, hint), oldest first.
    await run(mode, counter(mode, 'T4.13 new'), 1)
    expect(closedIndexes()).toEqual(Array.from({ length: n + 1 - floor }, (_, k) => k))
    expect(openEngines().length).toBe(floor)
  })
})

describe('production callers pass their own script count (A9)', () => {
  function luaTrigger(code: string): triggerscript {
    return {
      comment: 'c',
      type: 'manual',
      conditions: [],
      effect: [{ type: 'triggerlua', code }],
    } as unknown as triggerscript
  }

  function charWith(codes: string[]): character {
    return {
      type: 'character',
      lowLevelAccess: false,
      triggerscript: codes.map(luaTrigger),
    } as unknown as character
  }

  function expectEveryScriptPersisted(count: number, passes: number) {
    expect(createdEngines.length).toBe(count)
    for (const engine of openEngines()) {
      expect(engine.global.get('n')).toBe(passes)
    }
    expect(openEngines().length).toBe(count)
  }

  test('T4.9 button: floor+1 scripts keep their globals across passes', async () => {
    const floor = floorValue()
    const codes = Array.from({ length: floor + 1 }, (_, k) =>
      `function onButtonClick(id) n = (n or 0) + 1 end -- T4.9 ${k}`)
    const char = charWith(codes)
    for (let pass = 0; pass < 3; pass++) {
      await scriptings.runLuaInteractionTrigger('button', char, 'k')
    }
    expectEveryScriptPersisted(floor + 1, 3)
  })

  test('T4.10 edit: floor+1 scripts keep their globals across passes', async () => {
    const floor = floorValue()
    const codes = Array.from({ length: floor + 1 }, (_, k) =>
      `listenEdit('editInput', function(id, v) n = (n or 0) + 1 return v end) -- T4.10 ${k}`)
    const char = charWith(codes)
    for (let pass = 0; pass < 3; pass++) {
      await scriptings.runLuaEditTrigger(char, 'editinput', 'text')
    }
    expectEveryScriptPersisted(floor + 1, 3)
  })
})

// The timer functions of the node process, captured before any fake clock is installed.
const realSetTimeout = setTimeout

function realDelay(ms: number): Promise<void> {
  return new Promise((res) => { realSetTimeout(res, ms) })
}

// Polls with macrotasks, so it also works while the fake clock is installed (`vi.waitFor` would advance it).
async function untilReal(cond: () => boolean, ms = 5000): Promise<void> {
  let expired = false
  realSetTimeout(() => { expired = true }, ms)
  while (!cond()) {
    if (expired) {
      throw new Error('untilReal: condition not met in time')
    }
    await new Promise<void>((res) => setImmediate(res))
  }
}

describe('idle release (TL-2)', () => {
  // The literal value, not `LUA_IDLE_RELEASE_MS`: a changed constant must not hide behind the test.
  const IDLE = 300000

  afterEach(() => {
    vi.useRealTimers()
  })

  function fakeClock() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
  }

  function heldArgs() {
    return {
      char: {} as never,
      chat: { message: [] } as never,
      setVar: () => false,
      getVar: () => 'null',
      lowLevelAccess: true,
      mode: 'start',
    }
  }

  test('TT1 an engine idle for five minutes is closed, and the next call rebuilds a factory with reset globals', async () => {
    fakeClock()
    const mode = 'probe_idle_tt1'
    const code = counter(mode, 'TT1')
    expect((await run(mode, code)).res).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
    expect((await run(mode, code)).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
  })

  test('TT1g a release removes the accessors the build added and restores the ones it replaced', async () => {
    fakeClock()
    const snapshot = new Map<string | symbol, PropertyDescriptor>()
    for (const key of Reflect.ownKeys(globalThis)) {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
      if (descriptor) snapshot.set(key, descriptor)
    }
    const mode = 'probe_idle_tt1g'
    await run(mode, counter(mode, 'TT1g'))
    const touched: (string | symbol)[] = []
    for (const key of Reflect.ownKeys(globalThis)) {
      const get = Object.getOwnPropertyDescriptor(globalThis, key)?.get
      if (get && get !== snapshot.get(key)?.get) touched.push(key)
    }
    expect(touched.length).toBeGreaterThanOrEqual(1)
    vi.advanceTimersByTime(IDLE + 1)
    for (const key of touched) {
      const was = snapshot.get(key)
      const now = Object.getOwnPropertyDescriptor(globalThis, key)
      if (was) {
        expect(now?.get, String(key)).toBe(was.get)
      } else {
        expect(now, String(key)).toBeUndefined()
      }
    }
  })

  test('TT2 a call held across the countdown keeps its engine, and the countdown restarts at its end', async () => {
    fakeClock()
    const hold = deferred<{ type: 'success'; result: string }>()
    vi.mocked(requestChatData).mockImplementationOnce(() => hold.promise as never)
    await run('start', 'function onStart(id) return 0 end -- TT2 A')
    vi.advanceTimersByTime(IDLE - 1000)
    const held = scriptings.runScripted(
      'onStart = async(function(id) simpleLLM(id, "p"):await() return 1 end) -- TT2 B',
      heldArgs(),
    )
    await untilReal(() => vi.mocked(requestChatData).mock.calls.length > 0)
    expect(vi.getTimerCount()).toBeGreaterThanOrEqual(1)
    vi.advanceTimersByTime(2000)
    expect(createdEngines[1].global.isClosed()).toBe(false)
    hold.resolve({ type: 'success', result: 'r' })
    const res = await Promise.race([held, realDelay(5000).then(() => 'UNSETTLED' as const)])
    expect(res === 'UNSETTLED' ? res : res.res).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[1].global.isClosed()).toBe(true)
  })

  test('TT4 each call restarts the countdown', async () => {
    fakeClock()
    const mode = 'probe_idle_tt4'
    const code = counter(mode, 'TT4')
    await run(mode, code)
    vi.advanceTimersByTime(299000)
    await run(mode, code)
    vi.advanceTimersByTime(2000)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    vi.advanceTimersByTime(IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(true)
  })

  test('TT5a a call that has entered but not reached its mutex holds the release off', async () => {
    fakeClock()
    const mode = 'probe_idle_tt5a'
    const code = counter(mode, 'TT5a')
    await run(mode, code)
    vi.advanceTimersByTime(IDLE - 1)
    const second = run(mode, code)
    vi.advanceTimersByTime(2)
    expect((await second).res).toBe(2)
    expect(factoryControl.constructed).toBe(1)
  })

  test('TT5b the same for a call entering a mode never used before', async () => {
    fakeClock()
    const first = 'probe_idle_tt5b_a'
    const second = 'probe_idle_tt5b_b'
    await run(first, counter(first, 'TT5b A'))
    vi.advanceTimersByTime(IDLE - 1)
    const pending = run(second, counter(second, 'TT5b B'))
    vi.advanceTimersByTime(2)
    expect((await pending).res).toBe(1)
    expect(factoryControl.constructed).toBe(1)
  })

  test('TT5c a call started right after the release rebuilds, and one factory stays live', async () => {
    fakeClock()
    const mode = 'probe_idle_tt5c'
    const code = counter(mode, 'TT5c')
    await run(mode, code)
    vi.advanceTimersByTime(IDLE + 1)
    const next = run(mode, code)
    expect((await next).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
    expect(openEngines().length).toBe(1)
  })

  test('TT8a a call that throws still lets the next idle period release', async () => {
    fakeClock()
    await expect(run('probe_idle_tt8a', "error('TT8a synthetic') -- TT8a")).rejects.toThrow()
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
    const mode = 'probe_idle_tt8a_next'
    expect((await run(mode, counter(mode, 'TT8a next'))).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
  })

  test('TT8b a call that takes the abort early return still lets the idle period release', async () => {
    fakeClock()
    const mode = 'probe_idle_tt8b'
    const code = counter(mode, 'TT8b')
    await run(mode, code)
    const aborted = await scriptings.runScripted(code, {
      char: {} as never,
      chat: { message: [] } as never,
      mode,
      signal: AbortSignal.abort(),
    })
    expect(aborted.res).toBeUndefined()
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
    expect((await run(mode, code)).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
  })

  test('TT8d after an abort early return, a held call still keeps its engine open past the countdown', async () => {
    fakeClock()
    const mode = 'probe_idle_tt8d'
    const code = counter(mode, 'TT8d')
    await run(mode, code)
    await scriptings.runScripted(code, {
      char: {} as never,
      chat: { message: [] } as never,
      mode,
      signal: AbortSignal.abort(),
    })
    const hold = deferred<{ type: 'success'; result: string }>()
    vi.mocked(requestChatData).mockImplementationOnce(() => hold.promise as never)
    const held = scriptings.runScripted(
      'onStart = async(function(id) simpleLLM(id, "p"):await() return 1 end) -- TT8d held',
      heldArgs(),
    )
    await untilReal(() => vi.mocked(requestChatData).mock.calls.length > 0)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[1].global.isClosed()).toBe(false)
    hold.resolve({ type: 'success', result: 'r' })
    const res = await Promise.race([held, realDelay(5000).then(() => 'UNSETTLED' as const)])
    expect(res === 'UNSETTLED' ? res : res.res).toBe(1)
  })

  test('TT8c a call whose factory build fails still lets the next idle period release', async () => {
    fakeClock()
    factoryControl.failNext = true
    const mode = 'probe_idle_tt8c'
    await expect(run(mode, counter(mode, 'TT8c A'))).rejects.toThrow('synthetic wasm load failure')
    expect((await run(mode, counter(mode, 'TT8c B'))).res).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
    expect((await run(mode, counter(mode, 'TT8c B'))).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
  })
})

describe('idle release holds while the selected chat uses Lua', () => {
  // The literal value, not `LUA_IDLE_RELEASE_MS`: a changed constant must not hide behind the test.
  const IDLE = 300000

  function luaTrigger(code: string): triggerscript {
    return {
      comment: '',
      type: 'start',
      conditions: [],
      effect: [{ type: 'triggerlua', code }],
      lowLevelAccess: false,
    }
  }

  function plainTrigger(): triggerscript {
    return {
      comment: '',
      type: 'start',
      conditions: [],
      effect: [{ type: 'triggercode', code: 'return 1' }],
      lowLevelAccess: false,
    }
  }

  function luaCharacter(code: string): character {
    return { type: 'character', chaId: 'c', triggerscript: [luaTrigger(code)] } as unknown as character
  }

  async function database() {
    return import('../storage/database.svelte')
  }

  async function modules() {
    return import('./modules')
  }

  async function select(value: unknown) {
    vi.mocked((await database()).getCurrentCharacter).mockReturnValue(value as never)
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.mocked((await database()).getCurrentCharacter).mockImplementation(() => ({}) as never)
    vi.mocked((await database()).getDatabase).mockImplementation(() => ({ characters: [] }) as never)
    vi.mocked((await modules()).getModuleTriggers).mockImplementation(() => [])
  })

  test('H1 while a Lua character is selected no tick releases, the globals stay and one timer is pending', async () => {
    await select(luaCharacter('H1'))
    const mode = 'probe_hold_h1'
    const code = counter(mode, 'H1')
    expect((await run(mode, code)).res).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    vi.advanceTimersByTime(3 * IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
    expect((await run(mode, code)).res).toBe(2)
    expect(factoryControl.constructed).toBe(1)
  })

  test('H2 after leaving the Lua chat the release lands on the second tick, and the next run starts over', async () => {
    await select(luaCharacter('H2'))
    const mode = 'probe_hold_h2'
    const code = counter(mode, 'H2')
    await run(mode, code)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    await select({ type: 'character', chaId: 'plain', triggerscript: [] })
    vi.advanceTimersByTime(IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    vi.advanceTimersByTime(IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(true)
    expect((await run(mode, code)).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
  })

  test('H3 a chat whose only trigger has a non-Lua effect releases at five minutes', async () => {
    await select({ type: 'character', chaId: 'c', triggerscript: [plainTrigger()] })
    const mode = 'probe_hold_h3'
    await run(mode, counter(mode, 'H3'))
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
  })

  test('H4 with no character selected the release lands at five minutes', async () => {
    await select(undefined)
    const mode = 'probe_hold_h4'
    await run(mode, counter(mode, 'H4'))
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
  })

  test('H5 a group with a Lua member is held', async () => {
    await select({ type: 'group', chaId: 'g', characters: ['m1'], characterActive: [true] })
    vi.mocked((await database()).getDatabase).mockImplementation(
      () => ({ characters: [luaCharacter('H5')].map((member) => ({ ...member, chaId: 'm1' })) }) as never,
    )
    const mode = 'probe_hold_h5'
    await run(mode, counter(mode, 'H5'))
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    vi.advanceTimersByTime(2 * IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(false)
  })

  test('H6 a character without Lua in a chat whose modules have Lua is held', async () => {
    await select({ type: 'character', chaId: 'c', triggerscript: [] })
    vi.mocked((await modules()).getModuleTriggers).mockImplementation(() => [luaTrigger('H6')])
    const mode = 'probe_hold_h6'
    await run(mode, counter(mode, 'H6'))
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(false)
  })

  test('H7 switching to another Lua chat that has no engine keeps the engines', async () => {
    await select(luaCharacter('H7 A'))
    const mode = 'probe_hold_h7'
    const code = counter(mode, 'H7')
    await run(mode, code)
    vi.advanceTimersByTime(IDLE + 1)
    await select(luaCharacter('H7 B'))
    vi.advanceTimersByTime(3 * IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    expect((await run(mode, code)).res).toBe(2)
  })

  test('H8 a visit to a chat without Lua over one held tick, then back, keeps the globals', async () => {
    await select(luaCharacter('H8'))
    const mode = 'probe_hold_h8'
    const code = counter(mode, 'H8')
    await run(mode, code)
    vi.advanceTimersByTime(IDLE + 1)
    await select({ type: 'character', chaId: 'plain', triggerscript: [] })
    vi.advanceTimersByTime(IDLE)
    await select(luaCharacter('H8'))
    vi.advanceTimersByTime(IDLE)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    expect((await run(mode, code)).res).toBe(2)
    expect(factoryControl.constructed).toBe(1)
  })

  test('H9 the meter release ignores the open chat and clears the grace', async () => {
    await select(luaCharacter('H9'))
    const mode = 'probe_hold_h9'
    const code = counter(mode, 'H9')
    await run(mode, code)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(false)
    const meter = (globalThis as { __risuLuaMem?: { release(): Promise<{ released: boolean }> } }).__risuLuaMem
    expect(meter).toBeDefined()
    expect((await meter!.release()).released).toBe(true)
    expect(createdEngines[0].global.isClosed()).toBe(true)
    await select({ type: 'character', chaId: 'plain', triggerscript: [] })
    expect((await run(mode, code)).res).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[1].global.isClosed()).toBe(true)
  })

  test('H10 a scan that throws counts as no Lua chat, and no error escapes the timer', async () => {
    await select({ type: 'character', chaId: 'c', triggerscript: [] })
    vi.mocked((await modules()).getModuleTriggers).mockImplementation(() => {
      throw new Error('synthetic scan failure')
    })
    const mode = 'probe_hold_h10'
    await run(mode, counter(mode, 'H10'))
    expect(() => vi.advanceTimersByTime(IDLE + 1)).not.toThrow()
    expect(createdEngines[0].global.isClosed()).toBe(true)
  })
})
describe('a failed build or chunk leaves no committed state', () => {
  const IDLE = 300000

  afterEach(() => {
    vi.useRealTimers()
  })

  test('T-1802-1 a factory-not-ready failure commits nothing, the next call rebuilds and the idle release still closes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
    const mode = 'probe_nocommit_factory'
    const code = counter(mode, 'T-1802-1')
    factoryControl.failNext = true
    const a = run(mode, code)
    const b = run(mode, code)
    await expect(a).rejects.toThrow('synthetic wasm load failure')
    await expect(b).rejects.toThrow('The Lua factory is not ready')
    expect((await run(mode, code)).res).toBe(1)
    expect(createdEngines.length).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(createdEngines[0].global.isClosed()).toBe(true)
  })

  test('T-1802-2 a createEngine rejection commits nothing, the next call rebuilds', async () => {
    const mode = 'probe_nocommit_create'
    const code = counter(mode, 'T-1802-2')
    factoryControl.failCreateNext = true
    await expect(run(mode, code)).rejects.toThrow('synthetic createEngine failure')
    expect((await run(mode, code)).res).toBe(1)
    expect(createdEngines.length).toBe(1)
  })

  test('T-1802-6 a failed chunk closes its engine and takes no cache slot', async () => {
    const mode = 'probe_nocommit_slot'
    const floor = floorValue()
    for (let k = 0; k < floor; k++) {
      expect((await run(mode, counter(mode, `T-1802-6 A${k}`))).res).toBe(1)
    }
    await expect(run(mode, "error('x') -- T-1802-6 X")).rejects.toThrow('x')
    expect(createdEngines[0].global.isClosed()).toBe(true)
    expect((await run(mode, counter(mode, 'T-1802-6 Z'))).res).toBe(1)
    for (let k = 1; k < floor; k++) {
      expect(createdEngines[k].global.isClosed(), `A${k}`).toBe(false)
    }
    expect(createdEngines[floor].global.isClosed(), 'X').toBe(true)
    expect(createdEngines[floor + 1].global.isClosed(), 'Z').toBe(false)
  })
})

describe('a failed Lua engine load', () => {
  const IDLE = 300000

  afterEach(() => {
    vi.useRealTimers()
  })

  async function toastMock() {
    return vi.mocked((await import('../alert')).alertToast)
  }

  async function failedLoadCopy() {
    return (await import('../../lang')).language.luaEngineLoadFailed
  }

  // Regression reproducer: fails on a base that posts no notice for a failed build.
  test('F1 the first failed build posts one toast and rejects with the build error', async () => {
    const toast = await toastMock()
    factoryControl.failNext = true
    await expect(run('probe_fail_f1', counter('probe_fail_f1', 'F1'))).rejects.toThrow('synthetic wasm load failure')
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith(await failedLoadCopy())
  })

  // Regression reproducer: fails on a base that posts no notice for a failed build.
  test('F2 a second consecutive failure stays quiet, a success re-arms the toast, every failure retries', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
    const toast = await toastMock()
    const mode = 'probe_fail_f2'
    factoryControl.failNext = true
    await expect(run(mode, counter(mode, 'F2 a'))).rejects.toThrow('synthetic wasm load failure')
    expect(toast).toHaveBeenCalledTimes(1)
    factoryControl.failNext = true
    await expect(run(mode, counter(mode, 'F2 b'))).rejects.toThrow('synthetic wasm load failure')
    expect(toast).toHaveBeenCalledTimes(1)
    expect((await run(mode, counter(mode, 'F2 c'))).res).toBe(1)
    expect(factoryControl.constructed).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    factoryControl.failNext = true
    await expect(run(mode, counter(mode, 'F2 d'))).rejects.toThrow('synthetic wasm load failure')
    expect(toast).toHaveBeenCalledTimes(2)
    expect((await run(mode, counter(mode, 'F2 e'))).res).toBe(1)
    expect(factoryControl.constructed).toBe(2)
  })

  // Regression reproducer: fails on a base that posts no notice for a failed build.
  test('F3 concurrent first callers make one build and one toast', async () => {
    const toast = await toastMock()
    const mode = 'probe_fail_f3'
    const code = counter(mode, 'F3')
    factoryControl.failNext = true
    const a = run(mode, code)
    const b = run(mode, code)
    await expect(a).rejects.toThrow('synthetic wasm load failure')
    await expect(b).rejects.toThrow('The Lua factory is not ready')
    expect(toast).toHaveBeenCalledTimes(1)
  })

  // Diagnostic of the lazy runtime seam, not reproducer evidence: base has no runtime module to fail.
  test('F4 a failed runtime import rejects before any global is added, posts one toast and the next run builds', async () => {
    const toast = await toastMock()
    const mode = 'probe_fail_f4'
    const before = Object.getOwnPropertyNames(globalThis)
    runtimeControl.failRead = true
    await expect(run(mode, counter(mode, 'F4 a'))).rejects.toThrow('synthetic chunk load failure')
    expect(toast).toHaveBeenCalledTimes(1)
    expect(factoryControl.constructed).toBe(0)
    expect(Object.getOwnPropertyNames(globalThis)).toEqual(before)
    expect((await run(mode, counter(mode, 'F4 b'))).res).toBe(1)
    expect(factoryControl.constructed).toBe(1)
  })

  // Compatibility guard (passes before and after): single flight keeps call order.
  test('C1 four concurrent first runs share one build and keep call order', async () => {
    const mode = 'probe_fail_c1'
    const results = await Promise.all([1, 2, 3, 4].map(() => run(mode, counter(mode, 'C1'))))
    expect(results.map((result) => result.res)).toEqual([1, 2, 3, 4])
    expect(factoryControl.constructed).toBe(1)
  })

  // Diagnostic: the runtime export is read once per build, never before the first run and never for a warm factory.
  test('C2 the runtime export is read once per build', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
    const mode = 'probe_fail_c2'
    expect(runtimeControl.reads).toBe(0)
    await Promise.all([1, 2, 3, 4].map(() => run(mode, counter(mode, 'C2'))))
    expect(runtimeControl.reads).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    await run(mode, counter(mode, 'C2'))
    expect(runtimeControl.reads).toBe(2)
  })
})
