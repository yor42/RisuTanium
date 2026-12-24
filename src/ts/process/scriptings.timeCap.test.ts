// @vitest-environment node

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { LuaEngine } from 'wasmoon'
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest'
import { language } from '../../lang'
import { LUA_CALL_BUDGET_MS } from './luaTimeCap'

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
  getCurrentCharacter: vi.fn(() => ({ name: 'Selected' })),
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

// Shared with the mocked factory below, which is hoisted above every other statement.
const rig = vi.hoisted(() => ({
  engines: [] as LuaEngine[],
  // `close` is logged after the engine's own close ran; `remove` for every freed hook or allocator pointer.
  events: [] as string[],
  closedCalls: { resumes: 0, removes: 0 },
  clock: { ms: 0 },
  // Factories built since the test began.
  factories: 0,
  // Fake-clock cost of one `risuChatParser` call; Lua's `cbs` reaches it.
  costMs: 0.2,
  // Holds the next `createEngine` after it built its engine; `createGateReached` counts the held calls.
  createGate: null as Promise<void> | null,
  createGateReached: 0,
  // Called once, synchronously, by the first parser call that moves the clock past the budget.
  onCross: null as (() => void) | null,
  // One entry per `__rigGate()` call from Lua, in call order, across engines.
  gates: [] as { resolve: (value: string) => void }[],
  // Reads of the runtime module's `LuaFactory` export, which the factory build makes once per build.
  runtimeReads: 0,
}))

vi.mock('./luaRuntime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./luaRuntime')>()
  return {
    get LuaFactory() {
      rig.runtimeReads++
      return actual.LuaFactory
    },
  }
})

vi.mock('wasmoon', async (importOriginal) => {
  const wasmoon = await importOriginal<typeof import('wasmoon')>()
  class RecordingLuaFactory extends wasmoon.LuaFactory {
    constructor(...args: ConstructorParameters<typeof wasmoon.LuaFactory>) {
      super(...args)
      rig.factories++
    }

    async createEngine(...args: Parameters<InstanceType<typeof wasmoon.LuaFactory>['createEngine']>) {
      const engine = await super.createEngine(...args)
      rig.engines.push(engine)
      const global = engine.global
      // `__rigGate()` hands Lua a native promise that the test settles; `__rigGateValue()` reads the value
      // this engine's last gate settled with, for a top-level `coroutine.yield` that resumes without arguments.
      let lastGateValue: string | undefined
      global.set('__rigGate', () => new Promise<string>((settle) => {
        rig.gates.push({ resolve: (value: string) => { lastGateValue = value; settle(value) } })
      }))
      global.set('__rigGateValue', () => lastGateValue)
      // Counters increment before the delegate runs: a call on a closed state can trap inside the delegate.
      const newThread = global.newThread.bind(global)
      global.newThread = () => {
        const thread = newThread()
        const resume = thread.resume.bind(thread)
        thread.resume = (argCount?: number) => {
          if (thread.isClosed()) rig.closedCalls.resumes++
          return resume(argCount)
        }
        return thread
      }
      const remove = global.remove.bind(global)
      global.remove = (index: number) => {
        if (global.isClosed()) rig.closedCalls.removes++
        return remove(index)
      }
      const close = global.close.bind(global)
      global.close = () => {
        close()
        rig.events.push('close')
      }
      const module = global.lua.module
      const removeFunction = module.removeFunction
      module.removeFunction = (pointer: number) => {
        rig.events.push('remove')
        return removeFunction(pointer)
      }
      const gate = rig.createGate
      if (gate) {
        rig.createGate = null
        rig.createGateReached++
        await gate
      }
      return engine
    }
  }
  return { ...wasmoon, LuaFactory: RecordingLuaFactory }
})

const RELOAD_HOOK_TIMEOUT = 60000
vi.setConfig({ testTimeout: 30000 })

let scriptings: typeof import('./scriptings')
let alertToast: typeof import('../alert').alertToast
let hasher: typeof import('../parser/parser.svelte').hasher
let risuChatParser: typeof import('../parser/parser.svelte').risuChatParser
let toastMod: typeof import('../toast/toastHost.svelte')
// The stop notices, as the real toast host received them.
let postUndo: MockInstance<typeof import('../toast/toastHost.svelte').toastHost.postUndo>
let jsonLua = ''
let unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => { unhandled.push(reason) }

beforeEach(async () => {
  if (!jsonLua) {
    jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  }
  vi.resetModules()
  rig.engines.length = 0
  rig.events.length = 0
  rig.closedCalls.resumes = 0
  rig.closedCalls.removes = 0
  rig.clock.ms = 0
  rig.factories = 0
  rig.runtimeReads = 0
  rig.costMs = 0.2
  rig.createGate = null
  rig.createGateReached = 0
  rig.onCross = null
  rig.gates.length = 0
  unhandled = []
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  vi.spyOn(performance, 'now').mockImplementation(() => rig.clock.ms)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  process.on('unhandledRejection', onUnhandled)
  scriptings = await import('./scriptings')
  toastMod = await import('../toast/toastHost.svelte')
  postUndo = vi.spyOn(toastMod.toastHost, 'postUndo')
  alertToast = (await import('../alert')).alertToast
  hasher = (await import('../parser/parser.svelte')).hasher
  vi.mocked(alertToast).mockReset()
  vi.mocked(hasher).mockReset()
  // Lua's `cbs` reaches the chat parser: each call costs 0.2 ms of the fake clock, and `jump` moves
  // the clock by 600 s after the current task.
  risuChatParser = (await import('../parser/parser.svelte')).risuChatParser
  vi.mocked(risuChatParser).mockReset()
  vi.mocked(risuChatParser).mockImplementation(((value: string) => {
    rig.clock.ms += rig.costMs
    if (rig.onCross && rig.clock.ms > LUA_CALL_BUDGET_MS) {
      const crossed = rig.onCross
      rig.onCross = null
      crossed()
    }
    if (value === 'jump') {
      setTimeout(() => { rig.clock.ms += 600000 }, 0)
    }
    return value
  }) as never)
}, RELOAD_HOOK_TIMEOUT)

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  toastMod.resetToastHostForTests()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

// 60000 calls of 0.2 ms is 12000 ms of counted time: past the budget, in a bounded loop.
const RW = "for i = 1, 60000 do cbs('t') end"
const ALICE = { type: 'character', name: 'Alice' }
const BOB = { type: 'character', name: 'Bob' }

interface RunOptions {
  char?: object
  chat?: object
  data?: string
  setVar?: (key: string, value: string) => boolean | void
}

function run(mode: string, code: string, options: RunOptions = {}) {
  return scriptings.runScripted(code, {
    char: (options.char ?? ALICE) as never,
    chat: (options.chat ?? { message: [] }) as never,
    setVar: options.setVar ?? (() => false),
    getVar: () => 'null',
    mode,
    data: options.data,
  })
}

const pause = (ms: number) => new Promise((res) => setTimeout(res, ms))

// Polls with macrotasks until the condition holds.
async function until(cond: () => boolean, ms = 10000): Promise<void> {
  const deadline = Date.now() + ms
  while (!cond()) {
    if (Date.now() > deadline) {
      throw new Error('until: condition not met in time')
    }
    await pause(2)
  }
}

interface Deferred {
  promise: Promise<string>
  resolve: (value: string) => void
}

function deferred(): Deferred {
  let resolve: (value: string) => void = () => undefined
  const promise = new Promise<string>((res) => { resolve = res })
  return { promise, resolve }
}

function parserCalls(): number {
  return vi.mocked(risuChatParser).mock.calls.length
}

// One trip of `RW` is about 50,001 parser calls; two trips would pass 100,000.
const ONE_TRIP_CALLS = 75000

const trigger = (code: string) => ({ effect: [{ type: 'triggerlua', code }] })
const charWith = (...codes: string[]) => ({ type: 'character', name: 'Alice', triggerscript: codes.map(trigger) })

// A chunk that waits at a gate, then loops past the budget when the gate settles with 'loop'.
const gated = (tail: string, tag: string) =>
  `local h = coroutine.yield(__rigGate()) or __rigGateValue() if h == 'loop' then ${RW} end ${tail} -- ${tag}`

function toastTexts(): string[] {
  return postUndo.mock.calls.map((call) => call[0].text)
}

function expectOneStopNotice(name: string) {
  expect(toastTexts()).toEqual([language.luaTriggerStopped(name)])
}

describe('a trip ends the call, not the send', () => {
  test('T-1 a runaway handler stops: no result, no stop flag, one notice naming the run character', async () => {
    const code = `function onInput(id) ${RW} return 'finished' end -- T-1`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    expect(result.stopSending).toBe(false)
    await pause(0)
    expectOneStopNotice('Alice')
    expect(toastTexts()[0]).not.toContain('Selected')
    expect(rig.engines[0].global.isClosed()).toBe(true)
    // The engine is closed first and its hook pointer freed after it.
    expect(rig.events.at(-1)).toBe('remove')
    expect(rig.events).toContain('close')
    expect(rig.events.lastIndexOf('close')).toBeLessThan(rig.events.length - 1)
    const next = await run('input', "function onInput(id) return 'ok' end -- T-1 next")
    expect(next.res).toBe('ok')
    expect(unhandled).toEqual([])
  })

  test('T-2 a resumed async step stops', async () => {
    const code = `onInput = async(function(id) sleep(id, 0):await() ${RW} return 'finished' end) -- T-2`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines[0].global.isClosed()).toBe(true)
    expect(unhandled).toEqual([])
  })

  test('T-3 a runaway chunk stops: the run resolves and the next call of the same code is skipped', async () => {
    const code = `${RW} function onInput(id) return 'ok' end -- T-3`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    expect(result.stopSending).toBe(false)
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines[0].global.isClosed()).toBe(true)
    const again = await run('input', code)
    expect(again.res).toBeUndefined()
    expect(rig.engines.length).toBe(1)
    await pause(0)
    expectOneStopNotice('Alice')
  })

  test('T-4 a runaway inside the script\'s own pcall stops', async () => {
    const code = `function onInput(id)
      for k = 1, 4 do pcall(function() for i = 1, 15000 do cbs('t') end end) end
      return 'finished' end -- T-4`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })

  test('T-5 a runaway in a script-built promise callback releases the mode', async () => {
    const code = `function onInput(id)
      return Promise.create(function(res)
        sleep(id, 0):next(function() ${RW} res('finished') end):catch(function() end)
      end)
    end -- T-5`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    const later = await run('input', "function onInput(id) return 'ok' end -- T-5 next")
    expect(later.res).toBe('ok')
  })
})

describe('what counts as time', () => {
  test('T-6 await time is not counted', async () => {
    const code = `onInput = async(function(id)
      for i = 1, 30000 do cbs('t') end
      cbs('jump')
      sleep(id, 5):await()
      for i = 1, 30000 do cbs('t') end
      return 'done'
    end) -- T-6`
    const result = await run('input', code)
    expect(result.res).toBe('done')
    expect(toastTexts()).toEqual([])
  })

  test('T-7 stretches under the budget are untouched', async () => {
    const code = `for i = 1, 40000 do cbs('t') end
      function onInput(id) for i = 1, 40000 do cbs('t') end return 'value' end -- T-7`
    const result = await run('input', code)
    expect(result.res).toBe('value')
    expect(toastTexts()).toEqual([])
    expect(rig.engines[0].global.isClosed()).toBe(false)
  })

  test('T-8 the budget sits between 9.6 s and 10.4 s', async () => {
    const at = (calls: number, tag: string) => `function onInput(id) for i = 1, ${calls} do cbs('t') end return 'finished' end -- ${tag}`
    const under = await run('input', at(48000, 'T-8 under'))
    expect(under.res).toBe('finished')
    expect(toastTexts()).toEqual([])
    const over = await run('input', at(52000, 'T-8 over'))
    expect(over.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })
})

describe('edit and display modes follow the same rule', () => {
  test.each([
    ['editOutput', 'T-9'],
    ['editDisplay', 'T-9b'],
  ])('%s: the text stays unedited, earlier writes stay, one notice (%s)', async (mode, tag) => {
    const setVar = vi.fn(() => false)
    const code = `listenEdit('${mode}', function(id, v) setChatVar(id, 'k', '1') ${RW} return 'EDITED' end) -- ${tag}`
    const result = await run(mode, code, { data: 'original', setVar })
    expect(result.res).toBeUndefined()
    expect(setVar).toHaveBeenCalledWith('k', '1')
    await pause(0)
    expectOneStopNotice('Alice')
  })
})

describe('an engine that tripped outside a run', () => {
  test('T-10 a stray trip names its builder, switches its code off, and an edited text gets a new engine', async () => {
    const code = `function onInput(id)
      sleep(id, 200):next(function() ${RW} end):catch(function() end)
      return 'ok' end -- T-10`
    expect((await run('input', code, { char: ALICE })).res).toBe('ok')
    await pause(600)
    expect(toastTexts()).toEqual([language.luaTriggerStopped('Alice')])
    expect((await run('input', code, { char: BOB })).res).toBeUndefined()
    expect(rig.engines.length).toBe(1)
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(600)
    expect(toastTexts()).toEqual([language.luaTriggerStopped('Alice')])
    expect((await run('input', `${code} v2`, { char: BOB })).res).toBe('ok')
    expect(rig.engines.length).toBe(2)
    // The edited text's own stray trip lands inside this test, not in the next one.
    await pause(600)
    expect(toastTexts()).toEqual([language.luaTriggerStopped('Alice'), language.luaTriggerStopped('Bob')])
    expect(unhandled).toEqual([])
  })
})

describe('the stop flag', () => {
  test('T-11 a stop flag set before the trip stays; the trip never sets it', async () => {
    const code = `function onInput(id) stopChat(id) ${RW} return 'finished' end -- T-11`
    const result = await run('input', code)
    expect(result.stopSending).toBe(true)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })

  test('T-11b the same for a resumed async step', async () => {
    const code = `onInput = async(function(id) stopChat(id) sleep(id, 0):await() ${RW} return 'finished' end) -- T-11b`
    const result = await run('input', code)
    expect(result.stopSending).toBe(true)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })
})

describe('the notice and the retry rule', () => {
  test('T-13 a simple character gets the unnamed notice', async () => {
    const code = `function onInput(id) ${RW} return 'finished' end -- T-13`
    const result = await run('input', code, { char: { type: 'simple', chaId: 'x', customscript: [] } })
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('')
  })

  test('T-14 a handler-tripped code is skipped: one trip, one notice', async () => {
    const code = `function onInput(id) ${RW} return 'finished' end -- T-14`
    const first = await run('input', code)
    const second = await run('input', code)
    expect(first.res).toBeUndefined()
    expect(second.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines.length).toBe(1)
  })
})

describe('a script that swallows the stop is still stopped', () => {
  test('T-15 handler: a coroutine runaway returning false sets no flag', async () => {
    const code = `function onInput(id) coroutine.resume(coroutine.create(function() ${RW} end)) return false end -- T-15`
    const result = await run('input', code)
    expect(result.stopSending).toBe(false)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    await run('input', code)
    expect(rig.engines.length).toBe(1)
  })

  test('T-15b edit listener', async () => {
    const code = `listenEdit('editOutput', function(id, v)
      coroutine.resume(coroutine.create(function() ${RW} end)) return 'EDITED' end) -- T-15b`
    const result = await run('editOutput', code, { data: 'original' })
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })

  test('T-15c chunk', async () => {
    const code = `coroutine.resume(coroutine.create(function() ${RW} end))
      function onInput(id) return 'ok' end -- T-15c`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })
})

describe('a sibling branch after the latch', () => {
  test('T-16 cannot write', async () => {
    const setVar = vi.fn(() => false)
    const code = `function onInput(id)
      local p = sleep(id, 0)
      p:next(function() ${RW} end):catch(function() end)
      p:next(function() setChatVar(id, 'late', '1') end):catch(function() end)
      return p:next(function() return 'finished' end)
    end -- T-16`
    const result = await run('input', code, { setVar })
    expect(result.res).toBeUndefined()
    expect(setVar).not.toHaveBeenCalledWith('late', '1')
    await pause(50)
    expectOneStopNotice('Alice')
    expect(unhandled).toEqual([])
  })

  test('T-16b the async variant', async () => {
    const setVar = vi.fn(() => false)
    const code = `onInput = async(function(id)
      local p = sleep(id, 0)
      p:next(function() ${RW} end):catch(function() end)
      p:next(function() setChatVar(id, 'late', '1') end):catch(function() end)
      p:await()
      return 'finished'
    end) -- T-16b`
    const result = await run('input', code, { setVar })
    expect(result.res).toBeUndefined()
    expect(setVar).not.toHaveBeenCalledWith('late', '1')
    await pause(50)
    expectOneStopNotice('Alice')
    expect(unhandled).toEqual([])
  })
})

describe('a sibling runaway while the chunk awaits an ungated async API', () => {
  const chunk = (tag: string) => `local p = hash('', 'x')
    Promise.resolve(1):next(function() ${RW} end):catch(function() end)
    local h = p:await()
    function onInput(id) return 'ok' end -- ${tag}`

  test('T-17 the engine closes at once and nothing of it resumes when the value settles later', async () => {
    vi.mocked(hasher).mockImplementation(() => new Promise((res) => setTimeout(() => res('h' as never), 200)) as never)
    const result = await run('input', chunk('T-17'))
    expect(result.res).toBeUndefined()
    expect(result.stopSending).toBe(false)
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(400)
    expect(rig.closedCalls).toEqual({ resumes: 0, removes: 0 })
    expect(unhandled).toEqual([])
    const next = await run('input', "function onInput(id) return 'ok' end -- T-17 next")
    expect(next.res).toBe('ok')
  })

  test('T-17b a value that never settles still leaves the engine closed when the run resolves', async () => {
    vi.mocked(hasher).mockImplementation(() => new Promise(() => undefined) as never)
    const result = await run('input', chunk('T-17b'))
    expect(result.res).toBeUndefined()
    expect(rig.engines[0].global.isClosed()).toBe(true)
    expect(rig.closedCalls).toEqual({ resumes: 0, removes: 0 })
  })
})

describe('a tripped code stays off until its wait ends', () => {
  test('T-B1 after a chunk trip no mode builds an engine, runs Lua or posts a notice', async () => {
    const code = `${RW} function onInput(id) return 'ok' end
      listenEdit('editDisplay', function(id, v) return 'EDITED' end) -- T-B1`
    expect((await run('input', code)).res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    const calls = parserCalls()
    const editModes = ['editInput', 'editRequest', 'editOutput', 'editDisplay', 'editDisplay', 'editDisplay']
    for (const [index, mode] of editModes.entries()) {
      expect((await run(mode, code, { data: `d${index}` })).res).toBe(`d${index}`)
    }
    expect((await run('output', code)).res).toBeUndefined()
    expect((await run('start', code)).res).toBeUndefined()
    await pause(0)
    expect(rig.engines.length).toBe(1)
    expectOneStopNotice('Alice')
    expect(parserCalls()).toBe(calls)
  })

  const MODES = ['input', 'output', 'start', 'onButtonClick', 'onFormSubmit', 'editInput', 'editOutput', 'editRequest', 'editDisplay', 'someManualName']

  test.each(MODES)('T-B2 %s: a skipped call returns what a script without the handler returns', async (mode) => {
    const plain = 'local x = 1 -- T-B2 plain'
    const tripped = `${RW} function onInput(id) return 'ok' end -- T-B2 tripped`
    const options = { data: mode.startsWith('edit') ? 'payload' : undefined }
    const expected = await run(mode, plain, options)
    await run(mode === 'start' ? 'input' : 'start', tripped)
    const skipped = await run(mode, tripped, options)
    expect(skipped).toEqual(expected)
    expect(skipped.stopSending).toBe(false)
  })

  test('T-B2 an edit mode without data returns the empty string, as a script without the handler does', async () => {
    const tripped = `${RW} -- T-B2 undefined data`
    expect((await run('editInput', 'local x = 1 -- T-B2 undefined plain')).res).toBe('')
    await run('start', tripped)
    expect((await run('editInput', tripped)).res).toBe('')
  })

  test('T-B3 the skip holds for another character and another chat', async () => {
    const code = `${RW} function onInput(id) return 'ok' end function onOutput(id) return 'ok' end -- T-B3`
    await run('input', code, { char: ALICE })
    const otherChat = { message: [], id: 'other' }
    expect((await run('input', code, { char: BOB, chat: otherChat })).res).toBeUndefined()
    expect((await run('output', code, { char: BOB, chat: otherChat })).res).toBeUndefined()
    await pause(0)
    expect(rig.engines.length).toBe(1)
    expectOneStopNotice('Alice')
  })

  test('T-B4 a changed text runs again and trips with its own notice', async () => {
    const code = `${RW} function onInput(id) return 'ok' end -- T-B4`
    await run('input', code)
    await run('input', `${code} `)
    await pause(0)
    expect(rig.engines.length).toBe(2)
    expect(toastTexts().length).toBe(2)
  })

  test('T-B5 an idle release keeps the record and a skip builds no factory and leaves the counter balanced', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
    const flush = () => new Promise<void>((res) => setImmediate(res))
    const IDLE = 300000
    const tripped = `${RW} function onInput(id) return 'ok' end -- T-B5 X`
    const fine = "function onOutput(id) return 'ok' end -- T-B5 Y"
    await run('input', tripped)
    await flush()
    expect((await run('output', fine)).res).toBe('ok')
    expect(rig.engines.length).toBe(2)
    expect((await run('editDisplay', tripped, { data: 'd' })).res).toBe('d')
    expect(rig.engines.length).toBe(2)
    expect(rig.factories).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect(rig.engines[1].global.isClosed()).toBe(true)
    expect((await run('input', tripped)).res).toBeUndefined()
    await flush()
    expect(rig.factories).toBe(1)
    expect(rig.engines.length).toBe(2)
    expectOneStopNotice('Alice')
  })

  // Compatibility guard (passes before and after): a skipped tripped code never loads or builds the engine.
  test('T-B5b a tripped code after an idle release neither reads the runtime nor builds a factory', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
    const flush = () => new Promise<void>((res) => setImmediate(res))
    const IDLE = 300000
    const tripped = `${RW} function onInput(id) return 'ok' end -- T-B5b X`
    await run('input', tripped)
    await flush()
    const readsAfterBuild = rig.runtimeReads
    expect(rig.factories).toBe(1)
    vi.advanceTimersByTime(IDLE + 1)
    expect((await run('input', tripped)).res).toBeUndefined()
    await flush()
    expect(rig.runtimeReads).toBe(readsAfterBuild)
    expect(rig.factories).toBe(1)
  })

  test('T-B6 a call of a stopped code is skipped and leaves an untripped cached engine of its mode open', async () => {
    const code = `${RW} function onOutput(id) return 'ok' end function onInput(id) return 'in' end -- T-B6`
    rig.costMs = 0
    expect((await run('output', code)).res).toBe('ok')
    expect(rig.engines[0].global.isClosed()).toBe(false)
    rig.costMs = 0.2
    expect((await run('input', code)).res).toBeUndefined()
    await pause(0)
    expect((await run('output', code)).res).toBeUndefined()
    expect(rig.engines[0].global.isClosed()).toBe(false)
    expectOneStopNotice('Alice')
  })

  test('T-B7 a skip inserts no state and evicts no other engine', async () => {
    const floor = scriptings.LUA_ENGINES_PER_MODE_FLOOR
    for (let k = 0; k < floor; k++) {
      expect((await run('output', `function onOutput(id) return 'ok' end -- T-B7 ${k}`)).res).toBe('ok')
    }
    const tripped = `${RW} function onInput(id) return 'ok' end -- T-B7 X`
    await run('input', tripped)
    await run('output', tripped)
    for (let k = 0; k < floor; k++) {
      expect(rig.engines[k].global.isClosed()).toBe(false)
    }
  })

  test('T-B8 a handler trip switches the code off in every mode', async () => {
    const code = `function onInput(id) ${RW} end function onOutput(id) return 'ok' end -- T-B8`
    expect((await run('input', code)).res).toBeUndefined()
    expect((await run('output', code)).res).toBeUndefined()
    expect((await run('input', code)).res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines.length).toBe(1)
  })

  test('T-B9 a chunk error that is not a trip still rejects in every mode and records nothing (compatibility guard, passes before and after)', async () => {
    const code = "error('boom') -- T-B9"
    await expect(run('input', code)).rejects.toThrow('boom')
    await expect(run('output', code)).rejects.toThrow('boom')
    await pause(0)
    expect(toastTexts()).toEqual([])
  })

  test('T-B10 a skipped script leaves the other scripts of the trigger list in order and unchanged', async () => {
    const x = `listenEdit('editDisplay', function(id, v) ${RW} return v end) -- T-B10 X`
    const y = "listenEdit('editDisplay', function(id, v) return v .. '+Y' end) -- T-B10 Y"
    await run('editDisplay', x, { data: 'base' })
    expect(await scriptings.runLuaEditTrigger(charWith(x, y) as never, 'editdisplay', 'base')).toBe('base+Y')
    expect(await scriptings.runLuaEditTrigger(charWith(y, x) as never, 'editdisplay', 'base')).toBe('base+Y')
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines.length).toBe(2)
  })

  test('T-B11 a later trip of an engine that was built before the record posts no second notice', async () => {
    const code = `function onOutput(id) sleep(id, 200):next(function() ${RW} end):catch(function() end) return 'ok' end
      function onInput(id) ${RW} end -- T-B11`
    expect((await run('output', code)).res).toBe('ok')
    await run('input', code)
    await pause(600)
    expectOneStopNotice('Alice')
    expect(unhandled).toEqual([])
  })

  test('T-B12 a runaway edit listener costs one trip, not one per rendered message', async () => {
    const code = `listenEdit('editDisplay', function(id, v) ${RW} return v end) -- T-B12`
    for (let k = 0; k < 4; k++) {
      expect(await scriptings.runLuaEditTrigger(charWith(code) as never, 'editdisplay', `msg${k}`)).toBe(`msg${k}`)
    }
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines.length).toBe(1)
  })

  test('T-B13 a stray trip of a chunk-scheduled continuation records the code', async () => {
    vi.mocked(hasher).mockImplementation(() => new Promise((res) => setTimeout(() => res('h' as never), 200)) as never)
    const code = `hash('', 'x'):next(function() ${RW} end):catch(function() end)
      function onInput(id) return 'ok' end -- T-B13`
    expect((await run('input', code)).res).toBe('ok')
    await pause(600)
    expectOneStopNotice('Alice')
    expect((await run('editDisplay', code, { data: 'd' })).res).toBe('d')
    expect(rig.engines.length).toBe(1)
    expect((await run('input', code)).res).toBeUndefined()
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(600)
    expectOneStopNotice('Alice')
    expect(unhandled).toEqual([])
  })
})

describe('concurrent first trips of one code cost one trip', () => {
  test('T-C1 a second call queued on the same mode is skipped', async () => {
    const code = `${RW} function onInput(id) return 'ok' end -- T-C1`
    const results = await Promise.all([run('input', code), run('input', code)])
    expect(results.map((result) => result.res)).toEqual([undefined, undefined])
    await pause(0)
    expect(rig.engines.length).toBe(1)
    expectOneStopNotice('Alice')
    expect(parserCalls()).toBeLessThan(ONE_TRIP_CALLS)
  })

  test('T-C2 a call of another mode held in createEngine is skipped when it resumes', async () => {
    const code = `${RW} function onInput(id) return 'ok' end -- T-C2`
    let open: () => void = () => undefined
    rig.createGate = new Promise<void>((res) => { open = res })
    const held = run('editDisplay', code, { data: 'd' })
    await until(() => rig.createGateReached === 1)
    await run('input', code)
    const afterFirstTrip = parserCalls()
    open()
    expect((await held).res).toBe('d')
    expect(parserCalls()).toBe(afterFirstTrip)
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(0)
    expectOneStopNotice('Alice')
  })

  test('T-C3 a call of another mode suspended in its chunk stops when the first trip lands', async () => {
    const deferreds: Deferred[] = []
    vi.mocked(hasher).mockImplementation(() => { const d = deferred(); deferreds.push(d); return d.promise as never })
    const code = `local h = hash('', 'x'):await() if h == 'loop' then ${RW} end function onInput(id) return 'ok' end -- T-C3`
    const suspended = run('output', code)
    await until(() => deferreds.length === 1)
    const first = run('input', code)
    await until(() => deferreds.length === 2)
    rig.onCross = () => deferreds[0].resolve('loop')
    deferreds[1].resolve('loop')
    expect((await first).res).toBeUndefined()
    expect((await suspended).res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    expect(parserCalls()).toBeLessThan(ONE_TRIP_CALLS)
    expect(rig.engines[0].global.isClosed()).toBe(true)
    expect(rig.closedCalls).toEqual({ resumes: 0, removes: 0 })
    expect(unhandled).toEqual([])
  })

  test('T-C3b a one-hop wake queued inside the tripping stretch still stops', async () => {
    const code = gated("function onInput(id) return 'ok' end", 'T-C3b')
    const suspended = run('output', code)
    await until(() => rig.gates.length === 1)
    const first = run('input', code)
    await until(() => rig.gates.length === 2)
    rig.onCross = () => rig.gates[0].resolve('loop')
    rig.gates[1].resolve('loop')
    expect((await first).res).toBeUndefined()
    expect((await suspended).res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
    expect(parserCalls()).toBeLessThan(ONE_TRIP_CALLS)
    expect(rig.closedCalls).toEqual({ resumes: 0, removes: 0 })
  })

  test('T-C4 a call whose chunk just ended is stopped before its handler runs', async () => {
    const code = gated("function onInput(id) return 'ok' end function onOutput(id) return 'ok' end", 'T-C4')
    const finishing = run('output', code)
    await until(() => rig.gates.length === 1)
    const first = run('input', code)
    await until(() => rig.gates.length === 2)
    rig.gates[0].resolve('fine')
    rig.gates[1].resolve('loop')
    expect((await first).res).toBeUndefined()
    expect((await finishing).res).toBeUndefined()
    await pause(0)
    expectOneStopNotice('Alice')
  })
})

describe('a failed chunk is not committed', () => {
  test('T-1802-3 a chunk that defines onInput and then errors rejects every call and keeps no engine', async () => {
    const code = "function onInput(id) return 'half' end error('boom') -- T-1802-3"
    await expect(run('input', code)).rejects.toThrow('boom')
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await expect(run('input', code)).rejects.toThrow('boom')
    expect(rig.engines.length).toBe(2)
    expect(rig.engines[1].global.isClosed()).toBe(true)
    await pause(0)
    expect(toastTexts()).toEqual([])
  })

  test('T-1802-4 an edit pass with a broken script returns the unedited text on every pass', async () => {
    const x = "listenEdit('editDisplay', function(id, v) return v .. '+half' end) error('boom') -- T-1802-4 X"
    const y = "listenEdit('editDisplay', function(id, v) return v .. '+Y' end) -- T-1802-4 Y"
    expect(await scriptings.runLuaEditTrigger(charWith(x, y) as never, 'editdisplay', 'base')).toBe('base')
    expect(await scriptings.runLuaEditTrigger(charWith(x, y) as never, 'editdisplay', 'base')).toBe('base')
  })

  test('T-1802-5 a completed chunk is reused (compatibility guard)', async () => {
    const code = "function onInput(id) return 'ok' end -- T-1802-5"
    expect((await run('input', code)).res).toBe('ok')
    expect((await run('input', code)).res).toBe('ok')
    expect(rig.engines.length).toBe(1)
  })
})

const MIN = 60000
const waitLine = (minutes: number) => `It stays off for ${minutes} minutes.`
const RUN_AGAIN_DONE = 'The trigger script will run the next time it\'s needed.'

function waitLines(): (string | undefined)[] {
  return postUndo.mock.calls.map((call) => call[0].sub)
}

function liveNotices() {
  return toastMod.toastHost.visible.filter((toast) => toast.actionLabel !== undefined)
}

// Presses "Run again" on the n-th notice posted in this test.
async function runAgain(n = 0) {
  await toastMod.toastHost.activate(postUndo.mock.results[n]?.value)
}

// Its `onInput` loops past the budget; its `onOutput` counts its calls in a Lua global.
const TWO = `n = 0 function onOutput(id) n = n + 1 return n end function onInput(id) ${RW} return 'in' end`

async function stopWithIdleRelease(code: string) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
  rig.costMs = 20
  await run('input', code)
  await new Promise<void>((res) => setImmediate(res))
  const stoppedAt = rig.clock.ms
  vi.advanceTimersByTime(5 * MIN + 1)
  expect(rig.engines[0].global.isClosed()).toBe(true)
  return stoppedAt
}

describe('a stopped script comes back', () => {
  // Each form counts its runs in a Lua global before it loops, so a fresh engine returns 1.
  const FORMS: Record<string, { mode: string, code: string }> = {
    chunk: { mode: 'input', code: `n = (n or 0) + 1 ${RW} function onInput(id) return n end -- P1 chunk` },
    handler: { mode: 'input', code: `n = 0 function onInput(id) n = n + 1 ${RW} return n end -- P1 handler` },
    'edit listener': { mode: 'editOutput', code: `n = 0 listenEdit('editOutput', function(id, v) n = n + 1 ${RW} return n end) -- P1 edit` },
    stray: { mode: 'input', code: `n = 0 function onInput(id) n = n + 1 sleep(id, 50):next(function() ${RW} end):catch(function() end) return n end -- P1 stray` },
  }

  test.each(Object.keys(FORMS))('P1 a %s stop keeps the script off for 5 minutes and then runs it on a new engine', async (form) => {
    const { mode, code } = FORMS[form]
    const options = { data: mode.startsWith('edit') ? 'd' : undefined }
    rig.costMs = 20
    await run(mode, code, options)
    await pause(300)
    const stoppedAt = rig.clock.ms
    rig.clock.ms = stoppedAt + 5 * MIN - 1
    expect((await run(mode, code, options)).res).toBe(options.data)
    expect(rig.engines.length).toBe(1)
    rig.clock.ms = stoppedAt + 5 * MIN
    rig.costMs = 0
    expect((await run(mode, code, options)).res).toBe(1)
    expect(rig.engines.length).toBe(2)
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(100)
  })

  test('P1b an engine that tripped outside a run is replaced even if no call came while the script was off', async () => {
    const { mode, code } = FORMS.stray
    rig.costMs = 20
    await run(mode, code)
    await pause(300)
    expect(rig.engines[0].global.isClosed()).toBe(false)
    rig.clock.ms += 5 * MIN
    rig.costMs = 0
    expect((await run(mode, code)).res).toBe(1)
    expect(rig.engines.length).toBe(2)
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(100)
  })

  test('P2 an engine that did not trip is kept through the wait with its globals', async () => {
    rig.costMs = 20
    expect((await run('output', TWO)).res).toBe(1)
    await run('input', TWO)
    expect((await run('output', TWO)).res).toBeUndefined()
    expect(rig.engines[0].global.isClosed()).toBe(false)
    rig.clock.ms += 5 * MIN
    expect((await run('output', TWO)).res).toBe(2)
    expect(rig.engines.length).toBe(2)
  })

  test('P3 Run again allows the next call at once', async () => {
    rig.costMs = 20
    await run('input', TWO)
    await pause(0)
    await runAgain()
    expect(toastMod.toastHost.visible.map((toast) => [toast.kind, toast.text])).toEqual([['success', RUN_AGAIN_DONE]])
    rig.costMs = 0
    expect((await run('input', TWO)).res).toBe('in')
  })

  test.each(['the wait', 'Run again'])('P4 after %s and a successful call the next stop waits 10 minutes', async (way) => {
    rig.costMs = 20
    await run('input', TWO)
    await pause(0)
    if (way === 'the wait') {
      rig.clock.ms += 5 * MIN
    } else {
      await runAgain()
    }
    expect((await run('output', TWO)).res).toBe(1)
    await run('input', TWO)
    await pause(0)
    expect(waitLines()).toEqual([waitLine(5), waitLine(10)])
    expect(liveNotices().length).toBe(1)
  })

  test('P5 a call that found the script off at entry is skipped even if the wait ends before its turn (compatibility guard)', async () => {
    const stoppedAt = await stopWithIdleRelease(TWO)
    rig.clock.ms = stoppedAt + 5 * MIN - 1
    const call = run('input', TWO)
    rig.clock.ms = stoppedAt + 5 * MIN + 1
    expect((await call).res).toBeUndefined()
    expect(rig.factories).toBe(1)
  })

  const BOTH = "function onInput(id) return 'ok' end function onOutput(id) return 'ok' end"

  test('P6 a chunk stopped mid-way is never committed, and the allowed script runs on a new engine', async () => {
    const code = gated(BOTH, 'P6')
    const suspended = run('output', code)
    await until(() => rig.gates.length === 1)
    const first = run('input', code)
    await until(() => rig.gates.length === 2)
    rig.onCross = () => rig.gates[0].resolve('loop')
    rig.gates[1].resolve('loop')
    expect((await first).res).toBeUndefined()
    expect((await suspended).res).toBeUndefined()
    await pause(0)
    await runAgain()
    let settled = false
    const again = run('output', code).finally(() => { settled = true })
    await until(() => settled || rig.gates.length === 3)
    expect(settled).toBe(false)
    rig.gates[2].resolve('fine')
    expect((await again).res).toBe('ok')
    expect(rig.engines.length).toBe(3)
    expect(rig.closedCalls).toEqual({ resumes: 0, removes: 0 })
    expect(unhandled).toEqual([])
  })

  test('P7 a call suspended in its chunk runs normally when Run again is pressed before it resumes', async () => {
    const code = gated(BOTH, 'P7')
    const suspended = run('output', code)
    await until(() => rig.gates.length === 1)
    const first = run('input', code)
    await until(() => rig.gates.length === 2)
    rig.gates[1].resolve('loop')
    await first
    await pause(0)
    await runAgain()
    rig.gates[0].resolve('fine')
    expect((await suspended).res).toBe('ok')
    expect(rig.closedCalls).toEqual({ resumes: 0, removes: 0 })
  })

  test('P8 a call held in createEngine runs normally when Run again is pressed before it resumes', async () => {
    const code = `${RW} ${BOTH} -- P8`
    let open: () => void = () => undefined
    rig.createGate = new Promise<void>((res) => { open = res })
    const held = run('output', code)
    await until(() => rig.createGateReached === 1)
    await run('input', code)
    await pause(0)
    await runAgain()
    rig.costMs = 0
    open()
    expect((await held).res).toBe('ok')
  })

  test.each(['chunk', 'handler'])('P9 a still-stuck %s used by many modes and rows at once costs one trip and one notice', async (form) => {
    const code = form === 'chunk'
      ? `${RW} listenEdit('editDisplay', function(id, v) return v .. 'E' end) -- P9 chunk`
      : `local function f() ${RW} end function onInput(id) f() end function onOutput(id) f() end function onStart(id) f() end
        listenEdit('editDisplay', function(id, v) f() return v .. 'E' end) -- P9 handler`
    await run('input', code)
    await pause(0)
    rig.clock.ms += 5 * MIN
    const calls = parserCalls()
    await Promise.all([
      run('input', code),
      run('output', code),
      run('start', code),
      ...[1, 2, 3, 4].map((row) => run('editDisplay', code, { data: `d${row}` })),
    ])
    await pause(0)
    expect(parserCalls() - calls).toBeGreaterThan(0)
    expect(parserCalls() - calls).toBeLessThan(ONE_TRIP_CALLS)
    expect(waitLines()).toEqual([waitLine(5), waitLine(10)])
  })

  test('P10 a second engine that trips while the script is off posts no notice and does not lengthen the next wait', async () => {
    const code = `function onOutput(id) sleep(id, 200):next(function() ${RW} end):catch(function() end) return 'ok' end
      function onInput(id) ${RW} end -- P10`
    await run('output', code)
    await run('input', code)
    const calls = parserCalls()
    await pause(600)
    expect(parserCalls()).toBeGreaterThan(calls)
    rig.clock.ms += 5 * MIN
    rig.costMs = 20
    const beforeNextStop = parserCalls()
    await run('input', code)
    await pause(0)
    expect(parserCalls()).toBeGreaterThan(beforeNextStop)
    expect(waitLines()).toEqual([waitLine(5), waitLine(10)])
    expect(unhandled).toEqual([])
  })

  test('P11 a handler that loops after the script was allowed again is a new stop with a 10 minute wait', async () => {
    const code = `onOutput = async(function(id) local h = __rigGate():await() ${RW} return h end) function onInput(id) ${RW} end -- P11`
    const suspended = run('output', code)
    await until(() => rig.gates.length === 1)
    rig.costMs = 20
    await run('input', code)
    await pause(0)
    await runAgain()
    rig.gates[0].resolve('x')
    expect((await suspended).res).toBeUndefined()
    await pause(0)
    expect(waitLines()).toEqual([waitLine(5), waitLine(10)])
  })

  test('P12 a script stopped before an idle release runs on a new factory after its wait', async () => {
    await stopWithIdleRelease(TWO)
    rig.clock.ms += 5 * MIN
    rig.costMs = 0
    expect((await run('input', TWO)).res).toBe('in')
    expect(rig.factories).toBe(2)
  })
})

describe('the stop notice and its button', () => {
  test('N1 the notice says who, how long and how to run again, and stays 20 seconds', async () => {
    rig.costMs = 20
    await run('input', TWO)
    await pause(0)
    expect(postUndo.mock.calls.map((call) => call[0])).toEqual([expect.objectContaining({
      text: language.luaTriggerStopped('Alice'),
      sub: waitLine(5),
      actionLabel: 'Run again',
      durationMs: 20000,
    })])
    expect(alertToast).not.toHaveBeenCalled()
  })

  test('N2 a new stop replaces the still visible notice of that script', async () => {
    rig.costMs = 20
    await run('input', TWO)
    await pause(0)
    rig.clock.ms += 5 * MIN
    await run('input', TWO)
    await pause(0)
    expect(liveNotices().map((toast) => toast.sub)).toEqual([waitLine(10)])
  })

  test('N3 a button pressed after the wait ended says the same and leaves the stop count', async () => {
    rig.costMs = 20
    await run('input', TWO)
    await pause(0)
    rig.clock.ms += 5 * MIN
    await runAgain()
    expect(toastMod.toastHost.visible.map((toast) => toast.text)).toEqual([RUN_AGAIN_DONE])
    rig.costMs = 0
    expect((await run('input', TWO)).res).toBe('in')
    rig.costMs = 20
    await run('input', TWO)
    await pause(0)
    expect(waitLines()).toEqual([waitLine(5), waitLine(10)])
  })

  test('N4 two stopped scripts have two notices and each button allows only its own', async () => {
    rig.costMs = 20
    await run('input', `${TWO} -- N4 a`)
    await run('input', `${TWO} -- N4 b`)
    await pause(0)
    expect(liveNotices().length).toBe(2)
    await runAgain(0)
    rig.costMs = 0
    expect((await run('input', `${TWO} -- N4 a`)).res).toBe('in')
    expect((await run('input', `${TWO} -- N4 b`)).res).toBeUndefined()
  })
})
