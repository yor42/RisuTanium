// @vitest-environment node

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { LuaEngine } from 'wasmoon'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../lang'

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
}))

vi.mock('wasmoon', async (importOriginal) => {
  const wasmoon = await importOriginal<typeof import('wasmoon')>()
  class RecordingLuaFactory extends wasmoon.LuaFactory {
    async createEngine(...args: Parameters<InstanceType<typeof wasmoon.LuaFactory>['createEngine']>) {
      const engine = await super.createEngine(...args)
      rig.engines.push(engine)
      const global = engine.global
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
  unhandled = []
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  vi.spyOn(performance, 'now').mockImplementation(() => rig.clock.ms)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  process.on('unhandledRejection', onUnhandled)
  scriptings = await import('./scriptings')
  alertToast = (await import('../alert')).alertToast
  hasher = (await import('../parser/parser.svelte')).hasher
  vi.mocked(alertToast).mockReset()
  vi.mocked(hasher).mockReset()
  // Lua's `cbs` reaches the chat parser: each call costs 0.1 ms of the fake clock, and `jump` moves
  // the clock by 600 s after the current task.
  risuChatParser = (await import('../parser/parser.svelte')).risuChatParser
  vi.mocked(risuChatParser).mockReset()
  vi.mocked(risuChatParser).mockImplementation(((value: string) => {
    rig.clock.ms += 0.1
    if (value === 'jump') {
      setTimeout(() => { rig.clock.ms += 600000 }, 0)
    }
    return value
  }) as never)
}, RELOAD_HOOK_TIMEOUT)

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

// 60000 calls of 0.1 ms is 6000 ms of counted time: past the budget, in a bounded loop.
const RW = "for i = 1, 60000 do cbs('t') end"
const ALICE = { type: 'character', name: 'Alice' }
const BOB = { type: 'character', name: 'Bob' }

interface RunOptions {
  char?: object
  data?: string
  setVar?: (key: string, value: string) => boolean | void
}

function run(mode: string, code: string, options: RunOptions = {}) {
  return scriptings.runScripted(code, {
    char: (options.char ?? ALICE) as never,
    chat: { message: [] } as never,
    setVar: options.setVar ?? (() => false),
    getVar: () => 'null',
    mode,
    data: options.data,
  })
}

const pause = (ms: number) => new Promise((res) => setTimeout(res, ms))

function toastTexts(): string[] {
  return vi.mocked(alertToast).mock.calls.map((call) => String(call[0]))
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

  test('T-3 a runaway chunk stops: the run resolves and the next call rebuilds', async () => {
    const code = `${RW} function onInput(id) return 'ok' end -- T-3`
    const result = await run('input', code)
    expect(result.res).toBeUndefined()
    expect(result.stopSending).toBe(false)
    await pause(0)
    expectOneStopNotice('Alice')
    expect(rig.engines[0].global.isClosed()).toBe(true)
    const again = await run('input', code)
    expect(again.res).toBeUndefined()
    expect(rig.engines.length).toBe(2)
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
  test('T-6 await time is not counted (compatibility guard, passes before and after)', async () => {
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

  test('T-7 stretches under the budget are untouched (compatibility guard, passes before and after)', async () => {
    const code = `for i = 1, 40000 do cbs('t') end
      function onInput(id) for i = 1, 40000 do cbs('t') end return 'value' end -- T-7`
    const result = await run('input', code)
    expect(result.res).toBe('value')
    expect(toastTexts()).toEqual([])
    expect(rig.engines[0].global.isClosed()).toBe(false)
  })

  test('T-8 the budget sits between 4.8 s and 5.2 s', async () => {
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
  test('T-10 a stray trip names its builder and the next run gets a new engine', async () => {
    const code = `function onInput(id)
      sleep(id, 200):next(function() ${RW} end):catch(function() end)
      return 'ok' end -- T-10`
    expect((await run('input', code, { char: ALICE })).res).toBe('ok')
    await pause(600)
    expect(toastTexts()).toEqual([language.luaTriggerStopped('Alice')])
    expect((await run('input', code, { char: BOB })).res).toBe('ok')
    expect(rig.engines.length).toBe(2)
    expect(rig.engines[0].global.isClosed()).toBe(true)
    await pause(600)
    expect(toastTexts()).toEqual([language.luaTriggerStopped('Alice'), language.luaTriggerStopped('Bob')])
    expect((await run('input', code, { char: BOB })).res).toBe('ok')
    expect(rig.engines.length).toBe(3)
    // The third run's own stray trip lands inside this test, not in the next one.
    await pause(600)
    expect(toastTexts().length).toBe(3)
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

  test('T-14 every call is retried and trips again', async () => {
    const code = `function onInput(id) ${RW} return 'finished' end -- T-14`
    const first = await run('input', code)
    const second = await run('input', code)
    expect(first.res).toBeUndefined()
    expect(second.res).toBeUndefined()
    await pause(0)
    expect(toastTexts().length).toBe(2)
    expect(rig.engines.length).toBe(2)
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
    expect(rig.engines.length).toBe(2)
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
