// @vitest-environment node
/**
 * The trigger-Lua memory hook of `scriptings.ts` (#1715): the REAL `runScripted` and the real wasmoon engine run here,
 * with the measurement flag mocked. Guards that the meter reports the module's linear bytes, that `release` closes every
 * engine and drops the factory, that a later run rebuilds one, and that the ring keeps the longest call per entry.
 * MOCKED: the parser, alerts, storage, stores, modules and request layer, none of which these scripts reach.
 */
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolve } from 'node:path'
import v8 from 'node:v8'
import vm from 'node:vm'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ChatPhaseRecord, ChatPhaseRingHandle } from '../chatPhaseRing'

const flag = vi.hoisted(() => ({ measure: true }))

vi.mock('../memory/measureFlag', () => ({
  get MEASURE() {
    return flag.measure
  },
}))

vi.mock('../../parser/parser.svelte', () => ({ hasher: vi.fn(), risuChatParser: vi.fn() }))
vi.mock('../../alert', () => ({
  alertConfirm: vi.fn(),
  alertError: vi.fn(),
  alertInput: vi.fn(),
  alertNormal: vi.fn(),
  alertSelect: vi.fn(),
  alertToast: vi.fn(),
}))
vi.mock('../../globalApi.svelte', () => ({ fetchNative: vi.fn(), readImage: vi.fn() }))
vi.mock('../../tokenizer', () => ({ tokenize: vi.fn() }))
vi.mock('../../util', () => ({
  asBuffer: vi.fn(),
  getPersonaPrompt: vi.fn(),
  getUserIcon: vi.fn(),
  getUserName: vi.fn(),
}))
vi.mock('../../storage/database.svelte', () => ({
  getCurrentCharacter: vi.fn(() => ({})),
  getCurrentChat: vi.fn(() => ({ message: [] })),
  getDatabase: vi.fn(() => ({ characters: [] })),
  setDatabase: vi.fn(),
}))
vi.mock('../../stores.svelte', () => ({
  DBState: { db: {} },
  ReloadChatPointer: { update: vi.fn() },
  ReloadGUIPointer: { update: vi.fn() },
  selectedCharID: { subscribe: (run: (value: number) => void) => (run(0), () => undefined) },
}))
vi.mock('../modules', () => ({
  getModuleLorebooks: vi.fn(() => []),
  getModuleTriggers: vi.fn(() => []),
}))
vi.mock('../files/inlays', () => ({ getInlayAsset: vi.fn(), writeInlayImage: vi.fn() }))
vi.mock('../lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn() }))
vi.mock('../memory/hypamemory', () => ({ HypaProcesser: vi.fn() }))
vi.mock('../request/request', () => ({ requestChatData: vi.fn() }))
vi.mock('../stableDiff', () => ({ generateAIImage: vi.fn() }))

// `constructed` counts finished factory constructions; `module` is a weak reference to the newest factory's module, so
// the mock itself never keeps a module alive.
// `failMountNext` makes the next mountFile throw after the glue has run; `onMountFailure` lets a test observe the
// globals at that moment.
const factoryControl = vi.hoisted(() => ({
  constructed: 0,
  module: undefined as WeakRef<object> | undefined,
  failMountNext: false,
  onMountFailure: undefined as (() => void) | undefined,
}))
vi.mock('wasmoon', async (importOriginal) => {
  const wasmoon = await importOriginal<typeof import('wasmoon')>()
  class RecordingLuaFactory extends wasmoon.LuaFactory {
    constructor(...args: ConstructorParameters<typeof wasmoon.LuaFactory>) {
      super(...args)
      factoryControl.constructed++
    }

    async getLuaModule() {
      const luaWasm = await super.getLuaModule()
      factoryControl.module = new WeakRef(luaWasm.module)
      return luaWasm
    }

    async mountFile(...args: Parameters<InstanceType<typeof wasmoon.LuaFactory>['mountFile']>) {
      if (factoryControl.failMountNext) {
        factoryControl.failMountNext = false
        factoryControl.onMountFailure?.()
        throw new Error('synthetic mount failure')
      }
      return super.mountFile(...args)
    }
  }
  return { ...wasmoon, LuaFactory: RecordingLuaFactory }
})

type MeterGlobal = {
  __risuLuaMem?: {
    linearBytes(): Promise<number | null>
    release(): Promise<{ released: boolean, closed: number, before: number | null }>
    moduleRef(): Promise<WeakRef<object> | null>
  }
}

let runScripted: typeof import('../scriptings').runScripted
let jsonLua = ''

// The accessors of `globalThis` as the file started, taken after the import and before any run. A sentinel stands for
// an accessor a release must never touch.
let baseline = new Map<string | symbol, () => unknown>()
const SENTINEL = '__tl2G1Sentinel'

function accessorsOfGlobal(): Map<string | symbol, () => unknown> {
  const accessors = new Map<string | symbol, () => unknown>()
  for (const key of Reflect.ownKeys(globalThis)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    if (descriptor?.get && descriptor.configurable) {
      accessors.set(key, descriptor.get)
    }
  }
  return accessors
}

// A macrotask poll that works with real timers only; its deadline is a real timer too.
async function untilReal(cond: () => boolean, ms = 5000): Promise<void> {
  let expired = false
  setTimeout(() => { expired = true }, ms)
  while (!cond()) {
    if (expired) {
      throw new Error('untilReal: condition not met in time')
    }
    await new Promise<void>((res) => setImmediate(res))
  }
}

function run(tag: string, mode: string) {
  return runScripted(`-- ${tag}
function onStart(id) return 'ok' end`, {
    char: {} as never,
    chat: { message: [] } as never,
    mode,
  })
}

const meter = () => (globalThis as MeterGlobal).__risuLuaMem!

beforeAll(async () => {
  jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  runScripted = (await import('../scriptings')).runScripted
  Object.defineProperty(globalThis, SENTINEL, { configurable: true, get: () => 'sentinel' })
  baseline = accessorsOfGlobal()
})

describe('Lua memory meter', () => {
  test('linear bytes are null before a factory exists, a positive multiple of a wasm page after a run', async () => {
    expect(await meter().linearBytes()).toBeNull()
    await run('a', 'start')
    const bytes = await meter().linearBytes()
    expect(bytes).toBeGreaterThan(0)
    expect(bytes! % 65536).toBe(0)
  })

  test('release closes every engine, drops the factory, and the next run rebuilds one', async () => {
    await run('a', 'start')
    await run('b', 'other')
    const released = await meter().release()
    expect(released.closed).toBe(2)
    expect(released.before).toBeGreaterThan(0)
    expect(await meter().linearBytes()).toBeNull()
    await run('a', 'start')
    expect(await meter().linearBytes()).toBeGreaterThan(0)
  })

  test('the ring keeps the longest single call per entry', async () => {
    const { noteLuaCall } = await import('../chatPhaseRing')
    noteLuaCall('mode:x', 3, 0)
    noteLuaCall('mode:x', 9, 0)
    noteLuaCall('mode:x', 5, 0)
    const entry = ((globalThis as { __risuChatPhases?: { snapshot(): { kind: string, entry?: string, maxMs?: number }[] } }).__risuChatPhases)
      ?.snapshot().find(record => record.entry === 'mode:x')
    expect(entry?.maxMs).toBe(9)
  })
})

describe('release and the wasmoon globals (TL-2)', () => {
  test('G1 a release removes every accessor the build added and leaves the ones that were there', async () => {
    await run('G1', 'g1')
    const built = accessorsOfGlobal()
    const added = [...built].filter(([key, get]) => baseline.get(key) !== get)
    expect(added.length).toBeGreaterThanOrEqual(100)
    const released = await meter().release()
    const after = accessorsOfGlobal()
    for (const [key] of after) {
      expect(baseline.has(key), `${String(key)} survived the release`).toBe(true)
    }
    for (const [key, get] of baseline) {
      expect(after.get(key), `${String(key)} lost its getter`).toBe(get)
    }
    expect(after.has(SENTINEL)).toBe(true)
    expect(released.released).toBe(true)
  })

  test('G2 after a release the module is unreachable', async () => {
    await meter().release()
    await run('G2', 'g2')
    const ref = factoryControl.module!
    expect(ref.deref() !== undefined).toBe(true)
    const released = await meter().release()
    v8.setFlagsFromString('--expose-gc')
    const gc = vm.runInNewContext('gc') as () => void
    for (let i = 0; i < 10 && ref.deref() !== undefined; i++) {
      await new Promise<void>((res) => setImmediate(res))
      gc()
    }
    // A boolean, so a failure never prints the module object (its accessors abort when read).
    expect(ref.deref() === undefined, 'the module is still reachable').toBe(true)
    expect(released.released).toBe(true)
  })

  test('H1 a failed json.lua mount restores the accessors the build added', async () => {
    await meter().release()
    let addedAtFailure = 0
    factoryControl.onMountFailure = () => {
      addedAtFailure = [...accessorsOfGlobal()].filter(([key, get]) => baseline.get(key) !== get).length
    }
    factoryControl.failMountNext = true
    try {
      await expect(run('H1 A', 'start')).rejects.toThrow('synthetic mount failure')
    } finally {
      factoryControl.onMountFailure = undefined
    }
    expect(addedAtFailure).toBeGreaterThanOrEqual(100)
    const after = accessorsOfGlobal()
    for (const [key] of after) {
      expect(baseline.has(key), `${String(key)} survived the failed build`).toBe(true)
    }
    for (const [key, get] of baseline) {
      expect(after.get(key), `${String(key)} lost its getter`).toBe(get)
    }
    expect(await meter().linearBytes()).toBeNull()
    expect((await run('H1 B', 'start')).res).toBe('ok')
    await meter().release()
    for (const [key] of accessorsOfGlobal()) {
      expect(baseline.has(key), `${String(key)} survived the release`).toBe(true)
    }
  })

  test('TT7 a release during a factory build declines, and the build stays single-flight', async () => {
    await meter().release()
    const c0 = factoryControl.constructed
    const fetchMock = vi.mocked(fetch)
    const fetchesBefore = fetchMock.mock.calls.length
    let resolveHeld!: (response: Response) => void
    const held = new Promise<Response>((res) => { resolveHeld = res })
    fetchMock.mockImplementationOnce(() => held)
    const p = run('TT7 P', 'start')
    await untilReal(() => fetchMock.mock.calls.length > fetchesBefore)
    const released = await meter().release()
    const q = run('TT7 Q', 'start')
    resolveHeld(new Response(jsonLua, { status: 200 }))
    const results = [await p, await q]
    expect(factoryControl.constructed - c0).toBe(1)
    expect(released.released).toBe(false)
    expect(results.map((result) => result.res)).toEqual(['ok', 'ok'])
  })
})

describe('the release build check names the meter', () => {
  const CHECK = resolve(process.cwd(), 'util/checkReleaseDist.mjs')

  async function runCheck(source: string): Promise<number | null> {
    const dir = await mkdtemp(join(tmpdir(), 'risu-dist-check-'))
    try {
      await writeFile(join(dir, 'index.js'), source)
      return spawnSync(process.execPath, [CHECK, dir], { encoding: 'utf8' }).status
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  test('a build holding the meter global fails', async () => {
    expect(await runCheck('window.__risuLuaMem = 1')).toBe(1)
  })

  test('a build without it passes', async () => {
    expect(await runCheck('window.ok = 1')).toBe(0)
  })
})
