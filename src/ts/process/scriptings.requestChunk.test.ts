// @vitest-environment node

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { createChunkLoader } from '../chunkLoader'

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

// The real chunk module with the request caller rebuilt over an injected loader, so a load failure can be driven.
const h = vi.hoisted(() => ({
  alerts: [] as unknown[],
  loader: null as unknown as import('../chunkLoader').ChunkLoader<Pick<import('./sendChunk').RequestModule, 'requestChatData'>>,
}))
vi.mock('./sendChunk', async (importOriginal) => {
  const real = await importOriginal<typeof import('./sendChunk')>()
  const call = real.createRequestCaller(
    { peek: () => h.loader.peek(), load: (report) => h.loader.load(report) },
    (error) => { h.alerts.push(error) },
  )
  return { ...real, requestChatDataLazy: call }
})
vi.mock('./stableDiff', () => ({ generateAIImage: vi.fn() }))

const luaFactoryWasmUris = vi.hoisted((): (string | undefined)[] => [])
vi.mock('wasmoon', async (importOriginal) => {
  const wasmoon = await importOriginal<typeof import('wasmoon')>()
  class RecordingLuaFactory extends wasmoon.LuaFactory {
    constructor(customWasmUri?: string, environmentVariables?: Record<string, string>) {
      luaFactoryWasmUris.push(customWasmUri)
      super(customWasmUri, environmentVariables)
    }
  }
  return { ...wasmoon, LuaFactory: RecordingLuaFactory }
})

let runScripted: typeof import('./scriptings').runScripted

beforeAll(async () => {
  const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  const scriptings = await import('./scriptings')
  runScripted = scriptings.runScripted
})

beforeEach(() => {
  h.alerts.length = 0
})

// Each model call reports what the script saw: the success flag and the text.
const SCRIPT = `
  onStart = async(function(id)
    local simple = simpleLLM(id, "prompt"):await()
    local main = LLM(id, { { role = "user", content = "prompt" } })
    return tostring(simple.success) .. "|" .. simple.result .. "#" .. tostring(main.success) .. "|" .. main.result
  end)
`

const run = () => runScripted(SCRIPT, {
  char: {} as never,
  chat: { message: [] } as never,
  setVar: () => false,
  getVar: () => 'null',
  lowLevelAccess: true,
  mode: 'start',
})

test('a request chunk that fails to load gives the script its failure shape, one alert per attempt, and the next call retries', async () => {
  const requestChatData = vi.fn(async () => ({ type: 'success' as const, result: 'reply' }))
  let attempts = 0
  h.loader = createChunkLoader(async () => {
    attempts++
    if (attempts <= 2) throw new Error('chunk failed')
    return { requestChatData } as never
  })

  const failed = await run()

  // Both calls fail on their own attempt: the first attempt is forgotten before the second call starts.
  expect(failed.res).toBe('false|Error: chunk failed#false|Error: chunk failed')
  expect(h.alerts).toHaveLength(2)
  expect(requestChatData).not.toHaveBeenCalled()

  const retried = await run()

  expect(retried.res).toBe('true|reply#true|reply')
  expect(requestChatData).toHaveBeenCalledTimes(2)
  expect(h.alerts).toHaveLength(2)
})

test('every Lua model call asks for the chat\'s tools, axLLM in the translate mode too', async () => {
  const requestChatData = vi.fn(async (_arg: { chatTools?: boolean }, _mode: string) => ({ type: 'success' as const, result: 'reply' }))
  h.loader = createChunkLoader(async () => ({ requestChatData }) as never)

  await runScripted(`
    onStart = async(function(id)
      LLM(id, { { role = "user", content = "prompt" } })
      simpleLLM(id, "prompt"):await()
      axLLM(id, { { role = "user", content = "prompt" } })
      axLLM(id, { { role = "user", content = "prompt" } }, false, { mode = "translate" })
    end)
  `, { char: {} as never, chat: { message: [] } as never, setVar: () => false, getVar: () => 'null', lowLevelAccess: true, mode: 'start' })

  expect(requestChatData.mock.calls.map(([arg, mode]) => [mode, arg.chatTools])).toEqual([
    ['model', true], ['model', true], ['otherAx', true], ['translate', true],
  ])
})
