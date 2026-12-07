// @vitest-environment node
/**
 * The Lua API cost counter of `scriptings.ts`: the REAL `runScripted` and the real wasmoon engine run here, with the
 * measurement flag mocked. Guards that the measured wrapper text and the plain one define the same Lua functions with the
 * same results, that the plain text is the text a normal build ships, and that the boundary entries accumulate.
 * MOCKED: the parser, alerts, storage, stores, modules and request layer, none of which these scripts reach.
 */
import { readFile } from 'node:fs/promises'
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

type RingGlobal = { __risuChatPhases?: ChatPhaseRingHandle }
type LuaRecord = Extract<ChatPhaseRecord, { kind: 'lua' }>

// The plain readers text, copied literally: a normal build must keep shipping exactly this.
const PLAIN_READERS = `do
    local rowsAt, rowsRecent, rowsFull = __risuChatRowsAt, __risuChatRowsRecent, __risuChatRowsFull
    local origJson, origDecode = json, json.decode
    local origChatMain, origRecentMain, origFullMain = getChatMain, getRecentChatsMain, getFullChatMain
    __risuChatRowsAt, __risuChatRowsRecent, __risuChatRowsFull = nil, nil, nil

    local function build(r, s)
        local t = {}
        t.role = r[s]
        t.data = r[s + 1]
        t.time = r[s + 2]
        local chatId = r[s + 3]
        if chatId then
            t.chatId = chatId
        end
        return t
    end

    local function list(r)
        local res = {}
        local n = 1
        for s = 1, #r, 4 do
            res[n] = build(r, s)
            n = n + 1
        end
        return res
    end

    function getChat(id, index)
        local r = json == origJson and json.decode == origDecode and getChatMain == origChatMain and rowsAt(id, index)
        local result
        if r then
            if r[1] ~= nil then
                result = build(r, 1)
            end
        else
            result = json.decode(getChatMain(id, index))
        end
        return result
    end

    function getFullChat(id)
        local r = json == origJson and json.decode == origDecode and getFullChatMain == origFullMain and rowsFull(id)
        local result
        if r then
            result = list(r)
        else
            result = json.decode(getFullChatMain(id))
        end
        return result
    end

    function getRecentChats(id, count)
        local r = json == origJson and json.decode == origDecode and getRecentChatsMain == origRecentMain and rowsRecent(id, count)
        local result
        if r then
            result = list(r)
        else
            result = json.decode(getRecentChatsMain(id, count))
        end
        return result
    end
end`

const READERS_START = "json = require 'json'\n\n"
const READERS_END = '\n\nfunction setFullChat('

// The text of the three readers inside a wrapper, cut at the fixed markers around them.
function readersOf(wrapper: string): { before: string; readers: string; after: string } {
  const start = wrapper.indexOf(READERS_START) + READERS_START.length
  const end = wrapper.indexOf(READERS_END)
  expect(start, 'start marker').toBeGreaterThan(READERS_START.length - 1)
  expect(end, 'end marker').toBeGreaterThan(start)
  return { before: wrapper.slice(0, start), readers: wrapper.slice(start, end), after: wrapper.slice(end) }
}

let runScripted: typeof import('../scriptings').runScripted
let luaCodeWrapper: typeof import('../scriptings').luaCodeWrapper

function luaRecords(): LuaRecord[] {
  const ring = (globalThis as RingGlobal).__risuChatPhases
  return (ring?.snapshot() ?? []).flatMap((record) => (record.kind === 'lua' ? [record] : []))
}

function entryOf(name: string): LuaRecord | undefined {
  return luaRecords().find((record) => record.entry === name)
}

const MESSAGES = [
  { role: 'user', data: 'first', time: 1 },
  { role: 'char', data: 'second', time: 2, chatId: 'c2' },
  { role: 'user', data: 'third', time: 3 },
]

function runReaders(code: string) {
  return runScripted(code, {
    char: {} as never,
    chat: { message: structuredClone(MESSAGES) } as never,
    mode: 'start',
  })
}

const READERS_SCRIPT = (tag: string) => `
  -- ${tag}
  function onStart(id)
    local full = getFullChat(id)
    local recent = getRecentChats(id, 2)
    local one = getChat(id, 1)
    return table.concat({ #full, full[3].data, #recent, recent[1].data, one.data, one.chatId }, '|')
  end
`

beforeAll(async () => {
  const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  const scriptings = await import('../scriptings')
  runScripted = scriptings.runScripted
  luaCodeWrapper = scriptings.luaCodeWrapper
})

beforeEach(() => {
  flag.measure = true
})

afterEach(() => {
  ;(globalThis as RingGlobal).__risuChatPhases?.reset()
  delete (globalThis as RingGlobal).__risuChatPhases
})

describe('wrapper text', () => {
  test('a normal build wrapper carries the plain readers unchanged and no measurement name', () => {
    flag.measure = false
    const text = luaCodeWrapper('-- user code')
    expect(text).toContain(`json = require 'json'\n\n${PLAIN_READERS}\n\nfunction setFullChat(id, value)`)
    expect(text).not.toContain('__risuMeasure')
    for (const name of ['getChatRows', 'getRecentChatsRows', 'getFullChatRows']) {
      expect(text, name).not.toContain(name)
    }
  })

  test('the measured wrapper differs only in the three readers', () => {
    flag.measure = false
    const plain = readersOf(luaCodeWrapper('-- user code'))
    flag.measure = true
    const measured = readersOf(luaCodeWrapper('-- user code'))
    expect(measured.readers).toContain('__risuMeasureNow')
    expect(measured.before).toBe(plain.before)
    expect(measured.after).toBe(plain.after)
    expect(plain.readers).toBe(PLAIN_READERS)
    const names = (text: string) => [...text.matchAll(/function (\w+)\(/g)].map((match) => match[1])
    expect(names(measured.readers)).toEqual(names(plain.readers))
    expect(names(plain.readers)).toEqual(['build', 'list', 'getChat', 'getFullChat', 'getRecentChats'])
    // Removing the two measurement lines of each reader gives the plain text.
    expect(
      measured.readers
        .replace(/ {8}local startT = __risuMeasureNow\(\)\n/g, '')
        .replace(/ {8}__risuMeasureNote\('\w+', startT\)\n/g, ''),
    ).toBe(plain.readers)
  })
})

describe('real engine', () => {
  test('the readers return the same tables through the measured and the plain wrapper', async () => {
    flag.measure = false
    const plain = await runReaders(READERS_SCRIPT('plain'))
    flag.measure = true
    const measured = await runReaders(READERS_SCRIPT('measured'))
    expect(plain.res).toBe('3|third|2|second|second|c2')
    expect(measured.res).toBe(plain.res)
  })

  test('a measured run records the Lua wrapper totals, the rows totals and the mode, and no main call', async () => {
    await runReaders(READERS_SCRIPT('records'))
    for (const name of ['getFullChat', 'getRecentChats', 'getChat']) {
      expect(entryOf(name)?.count, name).toBe(1)
      expect(entryOf(`${name}Rows`)?.count, `${name}Rows`).toBe(1)
      expect(entryOf(`${name}Main`), `${name}Main`).toBeUndefined()
    }
    const rowChars = (messages: typeof MESSAGES) => messages.reduce((sum, m) => sum + m.role.length + m.data.length + ('chatId' in m ? (m as { chatId: string }).chatId.length : 0), 0)
    expect(entryOf('getFullChatRows')!.chars).toBe(rowChars(MESSAGES))
    expect(entryOf('getRecentChatsRows')!.chars).toBe(rowChars(MESSAGES.slice(1)))
    expect(entryOf('getChatRows')!.chars).toBe(rowChars(MESSAGES.slice(1, 2)))
    expect(entryOf('getFullChat')!.ms).toBeGreaterThanOrEqual(entryOf('getFullChatRows')!.ms)
    expect(entryOf('mode:start')?.count).toBe(1)
    expect(entryOf('engine:create')?.count).toBe(1)
  })

  test('a direct call of a main records the main entry with the JSON length', async () => {
    await runReaders(`
      -- direct main
      function onStart(id)
        return getFullChatMain(id)
      end
    `)
    const fullMain = entryOf('getFullChatMain')!
    expect(fullMain.count).toBe(1)
    expect(fullMain.chars).toBe(JSON.stringify(MESSAGES.map((m) => ({ role: m.role, data: m.data, time: m.time, ...('chatId' in m ? { chatId: m.chatId } : {}) }))).length)
  })

  test('a call that throws is not counted: a null entry makes the main throw and neither the reader nor the main is recorded', async () => {
    // runScripted reports a failing Lua handler as an absent result, not as a rejection.
    const result = await runScripted(
      `-- null entry\nfunction onStart(id) return tostring(#getFullChat(id)) end`,
      { char: {} as never, chat: { message: [MESSAGES[0], null] } as never, mode: 'start' },
    )
    expect(result.res).toBeUndefined()
    expect(entryOf('getFullChat')).toBeUndefined()
    expect(entryOf('getFullChatMain')).toBeUndefined()
  })

  test('a mode whose Lua function is absent records no mode entry', async () => {
    await runScripted('-- nothing defined here', { char: {} as never, chat: { message: [] } as never, mode: 'start' })
    expect(entryOf('mode:start')).toBeUndefined()
  })

  test('an edit mode records the stringify, the Lua call and the parse, and the value is unchanged', async () => {
    const result = await runScripted(
      `listenEdit('editInput', function(id, value, meta) return value .. '!' end)`,
      { char: {} as never, chat: { message: [] } as never, data: 'hello', meta: {}, mode: 'editInput' },
    )
    expect(result.res).toBe('hello!')
    for (const name of ['listen:stringify', 'listen:lua:editInput', 'listen:parse', 'mode:editInput']) {
      expect(entryOf(name)?.count, name).toBe(1)
    }
    expect(entryOf('listen:parse')!.chars).toBe('"hello!"'.length)
  })

  test('with the flag off nothing is recorded and the script result is the same', async () => {
    flag.measure = false
    const result = await runReaders(READERS_SCRIPT('flag off'))
    expect(result.res).toBe('3|third|2|second|second|c2')
    expect((globalThis as RingGlobal).__risuChatPhases).toBeUndefined()
  })
})
