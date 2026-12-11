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

type MeterGlobal = { __risuLuaMem?: { linearBytes(): Promise<number | null>, release(): Promise<{ closed: number, before: number | null }> } }

let runScripted: typeof import('../scriptings').runScripted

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
  const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  runScripted = (await import('../scriptings')).runScripted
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
