// @vitest-environment node
/**
 * The Lua chat readers of `scriptings.ts` (`getFullChat`, `getRecentChats`, `getChat`): the REAL `runScripted`, the real
 * wasmoon engine and the real `public/lua/json.lua` run here. Guards that every reader returns the same Lua-visible
 * tables as `json.decode(<X>Main(...))` in the same engine (array order, keys present, `math.type`, string bytes and
 * the `pairs()` order, which follows the engine's hash seed), that the rows path is taken for ordinary chats and the
 * JSON path for values wasmoon cannot push identically, and that card overrides, selection edges and the hidden rows
 * globals behave as before.
 * MOCKED: the parser, alerts, storage, stores, modules and request layer, none of which these scripts reach.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ChatPhaseRecord, ChatPhaseRingHandle } from '../chatPhaseRing'

const flag = vi.hoisted(() => ({ measure: false }))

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

import { getCurrentChat } from '../../storage/database.svelte'

type RingGlobal = { __risuChatPhases?: ChatPhaseRingHandle }
type LuaRecord = Extract<ChatPhaseRecord, { kind: 'lua' }>
type Msg = Record<string, unknown>

let runScripted: typeof import('../scriptings').runScripted
let chatRowsOf: typeof import('../scriptings').chatRowsOf

function luaRecords(): LuaRecord[] {
  const ring = (globalThis as RingGlobal).__risuChatPhases
  return (ring?.snapshot() ?? []).flatMap((record) => (record.kind === 'lua' ? [record] : []))
}

function entryOf(name: string): LuaRecord | undefined {
  return luaRecords().find((record) => record.entry === name)
}

function resetRing(): void {
  ;(globalThis as RingGlobal).__risuChatPhases?.reset()
}

beforeAll(async () => {
  const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  const scriptings = await import('../scriptings')
  runScripted = scriptings.runScripted
  chatRowsOf = scriptings.chatRowsOf
})

beforeEach(() => {
  flag.measure = false
  vi.mocked(getCurrentChat).mockImplementation(() => ({ message: [] }) as never)
})

afterEach(() => {
  resetRing()
  delete (globalThis as RingGlobal).__risuChatPhases
  vi.restoreAllMocks()
})

let tagCounter = 0
function nextTag(label: string): string {
  tagCounter += 1
  return `${label} #${tagCounter}`
}

// Runs a card whose `onStart` returns a string, against `messages` (`undefined` is no current chat).
async function runCard(code: string, messages: readonly unknown[] | undefined): Promise<unknown> {
  if (messages === undefined) {
    vi.mocked(getCurrentChat).mockImplementation(() => undefined as never)
  }
  const result = await runScripted(code, {
    char: {} as never,
    chat: (messages === undefined ? undefined : { message: messages }) as never,
    mode: 'start',
  })
  return result.res
}

// --- fixtures -----------------------------------------------------------------------------------

const MESSAGES: Msg[] = [
  { role: 'user', data: 'first', time: 1 },
  { role: 'char', data: 'second', time: 2, chatId: 'c2' },
  { role: 'user', data: 'third', time: 3 },
]

const BASE: Msg = { role: 'user', data: 'x', time: 1 }
const withField = (field: string, value: unknown): Msg => ({ ...BASE, [field]: value })

// Messages whose rows must not be built: each is one value the JSON path decodes differently from a direct push.
// Import-reachable values arrive from a JSON parse; NaN, the infinities, undefined and holes exist only at runtime.
const ODD_CLASSES: { name: string; message: Msg }[] = [
  { name: 'time NaN', message: withField('time', Number.NaN) },
  { name: 'time Infinity', message: withField('time', Number.POSITIVE_INFINITY) },
  { name: 'time -Infinity', message: withField('time', Number.NEGATIVE_INFINITY) },
  { name: 'time 1e20', message: withField('time', 1e20) },
  { name: 'time 1e21', message: withField('time', 1e21) },
  { name: 'time 2^53', message: withField('time', 2 ** 53) },
  { name: 'time 2^53+2', message: withField('time', 2 ** 53 + 2) },
  { name: 'time -(2^53)', message: withField('time', -(2 ** 53)) },
  { name: 'time 2^63', message: withField('time', 2 ** 63) },
  { name: 'time string', message: withField('time', '123') },
  { name: 'time true', message: withField('time', true) },
  { name: 'data NUL', message: withField('data', 'a\u0000b') },
  { name: 'data lone high', message: withField('data', 'a\ud800') },
  { name: 'data lone low', message: withField('data', '\udc00b') },
  { name: 'data high then U+0001', message: withField('data', '\ud800\u0001') },
  { name: 'data null', message: withField('data', null) },
  { name: 'data undefined', message: withField('data', undefined) },
  { name: 'data number', message: withField('data', 123) },
  { name: 'data object', message: withField('data', { big: 1e20 }) },
  { name: 'data array', message: withField('data', ['a']) },
  { name: 'role undefined', message: withField('role', undefined) },
  { name: 'role null', message: withField('role', null) },
  { name: 'role number', message: withField('role', 9) },
  { name: 'role NUL', message: withField('role', 'u\u0000') },
  { name: 'chatId number', message: withField('chatId', 5) },
  { name: 'chatId object', message: withField('chatId', { a: 1 }) },
  { name: 'chatId NUL', message: withField('chatId', 'x\u0000y') },
  { name: 'chatId lone high', message: withField('chatId', 'x\ud800') },
  // The same kind of value as an import makes it: a hand-written import-style JSON text, parsed.
  ...(JSON.parse('[{"role":"user","data":"a\\u0000b","time":2,"chatId":"x\\ud800"},{"role":"char","data":"\\udc00","time":1e20}]') as Msg[]).map(
    (message, index) => ({ name: `parsed import #${index}`, message }),
  ),
]

const BODY_UNIT = '본문 😀 "q" \\ / \u0001 \t\n '
const LONG_BODY = BODY_UNIT.repeat(8000)

const ELIGIBLE_LIST: Msg[] = [
  { role: 'user', data: 'plain' },
  { role: 'char', data: '한국어 답변 😀🎉', time: 1765000000000, chatId: 'c-2', saying: 'x', generationInfo: { model: 'm' } },
  { role: 'user', data: 'quote " backslash \\ slash / ctl \u0001\u001f tab \t nl \n', time: 0, chatId: '' },
  { role: 'char', data: '', time: -0 },
  { role: 'user', data: BODY_UNIT.repeat(50), time: 1.5, chatId: 'c-5' },
  { role: 'char', data: 'tiny', time: 5e-324 },
  { role: 'user', data: 'big int', time: 2 ** 53 - 1, chatId: 'c-7' },
  { role: 'char', data: 'neg', time: -(2 ** 53 - 1) },
  { role: '', data: 'empty role', time: 4 },
  { role: 'user', data: 'last without chat id', time: 9 },
]

const HOLEY: unknown[] = [MESSAGES[0], undefined, MESSAGES[2]]
delete HOLEY[1]

// The 136k-character body costs the json.lua decode most of a second per seed, so it runs on every eighth seed.
const LONG_CASE = 'long body only'
const LONG_CASE_EVERY = 8
const CORPUS: { name: string; messages: readonly unknown[] | undefined }[] = [
  { name: 'eligible list', messages: ELIGIBLE_LIST },
  { name: 'messages fixture', messages: MESSAGES },
  { name: 'empty chat', messages: [] },
  { name: 'no current chat', messages: undefined },
  { name: LONG_CASE, messages: [{ role: 'user', data: LONG_BODY, time: 1.5, chatId: 'c-5' }] },
  ...ODD_CLASSES.map(({ name, message }) => ({ name: `odd ${name}`, messages: [message] })),
  ...ODD_CLASSES.filter((_, index) => index % 4 === 0).map(({ name, message }) => ({
    name: `mixed ${name}`,
    messages: [MESSAGES[0], message, MESSAGES[1], ...ELIGIBLE_LIST.slice(0, 2)],
  })),
  { name: 'null entry', messages: [MESSAGES[0], null, MESSAGES[2]] },
  { name: 'null entry alone', messages: [null] },
  { name: 'string entry', messages: [MESSAGES[0], 'text'] },
  { name: 'hole', messages: HOLEY },
]

// --- the golden parity card ---------------------------------------------------------------------

const KEYS = ['role', 'data', 'time', 'chatId'] as const

function insertionOrders(keys: readonly string[]): string[][] {
  if (keys.length <= 1) {
    return [[...keys]]
  }
  return keys.flatMap((key, index) =>
    insertionOrders([...keys.slice(0, index), ...keys.slice(index + 1)]).map((rest) => [key, ...rest]),
  )
}

const ORDERS_3 = insertionOrders(KEYS.slice(0, 3))
const ORDERS_4 = insertionOrders(KEYS)
const luaOrders = (orders: string[][]) => `{${orders.map((order) => `{${order.map((key) => `'${key}'`).join(',')}}`).join(',')}}`

// Per call, the reader result and `json.decode(<X>Main(...))` are compared in the engine with `pairs()` order, `math.type`,
// number text and string bytes, or the stripped error messages when both throw. The control tables show how the sweep
// tells insertion orders apart.
const GOLDEN_CARD = (tag: string) => String.raw`
  -- ${tag}
  local ORDERS3 = ${luaOrders(ORDERS_3)}
  local ORDERS4 = ${luaOrders(ORDERS_4)}

  local function hex(s)
    return (s:gsub('.', function(c) return string.format('%02x', c:byte()) end))
  end

  local function short(v)
    local t = type(v)
    if t == 'string' then return 's' .. #v .. ':' .. hex(v:sub(1, 24)) end
    if t == 'number' then return math.type(v) .. ':' .. string.format('%.17g', v) end
    if t == 'table' then
      local parts = {}
      for k, x in pairs(v) do parts[#parts + 1] = short(k) .. '=' .. short(x) end
      return '{' .. table.concat(parts, ',') .. '}'
    end
    return tostring(v)
  end

  local function same(a, b)
    if type(a) ~= type(b) then return false end
    local t = type(a)
    if t == 'number' then
      return math.type(a) == math.type(b) and string.format('%.17g', a) == string.format('%.17g', b)
    end
    if t == 'table' then
      local ka, va = next(a)
      local kb, vb = next(b)
      while ka ~= nil do
        if kb == nil or not same(ka, kb) or not same(va, vb) then return false end
        ka, va = next(a, ka)
        kb, vb = next(b, kb)
      end
      return kb == nil
    end
    return a == b
  end

  local function strip(e)
    return (tostring(e):gsub('^.-:%d+: ', ''))
  end

  local function keysOf(t)
    local keys = {}
    for k in pairs(t) do keys[#keys + 1] = k end
    return table.concat(keys, ',')
  end

  function onStart(id)
    local lines = {}
    local function cmp(label, reader, main, ...)
      local args = table.pack(id, ...)
      local oka, a = pcall(reader, table.unpack(args, 1, args.n))
      local okb, b = pcall(function(...) return json.decode(main(...)) end, table.unpack(args, 1, args.n))
      local match
      if oka ~= okb then
        match = false
      elseif not oka then
        match = strip(a) == strip(b)
      else
        match = same(a, b)
      end
      lines[#lines + 1] = label .. '\t' .. tostring(match) .. '\t' .. (oka and short(a) or ('err ' .. strip(a))) .. '\t' .. (okb and short(b) or ('err ' .. strip(b)))
    end
    cmp('full', getFullChat, getFullChatMain)
    for _, count in ipairs({0, 1, 2, 5}) do
      cmp('recent ' .. count, getRecentChats, getRecentChatsMain, count)
    end
    for _, index in ipairs({0, 1, -1, 99}) do
      cmp('chat ' .. index, getChat, getChatMain, index)
    end

    local vals = {role = 'user', data = 'a', time = 1, chatId = 'c'}
    lines[#lines + 1] = 'ref3\t\t' .. keysOf(json.decode('{"role":"user","data":"a","time":1}'))
    lines[#lines + 1] = 'ref4\t\t' .. keysOf(json.decode('{"role":"user","data":"a","time":1,"chatId":"c"}'))
    lines[#lines + 1] = 'preset3\t\t' .. keysOf({role = 'user', data = 'a', time = 1})
    lines[#lines + 1] = 'preset4\t\t' .. keysOf({role = 'user', data = 'a', time = 1, chatId = 'c'})
    for _, group in ipairs({ORDERS3, ORDERS4}) do
      for _, order in ipairs(group) do
        local t = {}
        for _, k in ipairs(order) do t[k] = vals[k] end
        lines[#lines + 1] = 'ctrl' .. #order .. '\t' .. table.concat(order, ',') .. '\t' .. keysOf(t)
      end
    end
    return table.concat(lines, '\n')
  end
`

const SEEDS = 32

type SweepResult = {
  mismatches: string[]
  control: Map<string, Set<string>>
  caseCount: number
}

async function sweepGolden(seeds: number): Promise<SweepResult> {
  const mismatches: string[] = []
  const control = new Map<string, Set<string>>()
  let caseCount = 0
  for (let seed = 0; seed < seeds; seed += 1) {
    // A new tag is a new engine; the engine's table hash seed follows the stubbed clock.
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1765000000000 + seed * 1000)
    try {
      const code = GOLDEN_CARD(nextTag(`golden seed ${seed}`))
      for (const { name, messages } of CORPUS) {
        if (name === LONG_CASE && seed % LONG_CASE_EVERY !== 0) {
          continue
        }
        const res = await runCard(code, messages)
        expect(typeof res, `${name} seed ${seed}`).toBe('string')
        for (const line of (res as string).split('\n')) {
          const [label, match, a, b] = line.split('\t')
          if (/^(ref|preset|ctrl)/.test(label)) {
            if (name === CORPUS[0].name) {
              const key = label.startsWith('ctrl') ? `${label}|${match}` : label
              const set = control.get(key) ?? new Set<string>()
              set.add(`${seed}:${a}`)
              control.set(key, set)
            }
            continue
          }
          caseCount += 1
          if (match !== 'true') {
            mismatches.push(`seed ${seed} ${name} ${label}: reader ${a} | decode ${b}`)
          }
        }
      }
    } finally {
      nowSpy.mockRestore()
    }
  }
  return { mismatches, control, caseCount }
}

// For a control (an insertion order or a constructor), the seeds on which its key order differs from json.lua's.
function seedsDiffering(control: Map<string, Set<string>>, key: string, refKey: string): number {
  const ref = new Map([...(control.get(refKey) ?? [])].map((entry) => [entry.split(':')[0], entry.slice(entry.indexOf(':') + 1)]))
  let differing = 0
  for (const entry of control.get(key) ?? []) {
    const seed = entry.split(':')[0]
    if (entry.slice(entry.indexOf(':') + 1) !== ref.get(seed)) {
      differing += 1
    }
  }
  return differing
}

describe('golden parity with json.decode', () => {
  test('every reader returns what json.decode of its main returns, on every swept hash seed', async () => {
    const { mismatches, control, caseCount } = await sweepGolden(SEEDS)
    expect(caseCount).toBe((SEEDS * (CORPUS.length - 1) + SEEDS / LONG_CASE_EVERY) * 9)
    expect(mismatches.slice(0, 5)).toEqual([])

    // The sweep must tell insertion orders apart, or equality above would prove nothing about pairs() order.
    const groups: [string[][], string][] = [[ORDERS_3, 'ref3'], [ORDERS_4, 'ref4']]
    for (const [orders, refKey] of groups) {
      for (const order of orders) {
        const key = `ctrl${order.length}|${order.join(',')}`
        const differing = seedsDiffering(control, key, refKey)
        if (order.join(',') === KEYS.slice(0, order.length).join(',')) {
          expect(differing, `identity order ${order.join(',')} must equal json order on every seed`).toBe(0)
        } else {
          expect(differing, `sweep not discriminating for order ${order.join(',')}`).toBeGreaterThan(0)
        }
      }
    }
    expect(seedsDiffering(control, 'preset3', 'ref3'), 'sweep not discriminating for the presized constructor').toBeGreaterThan(0)
    expect(seedsDiffering(control, 'preset4', 'ref4'), 'sweep not discriminating for the presized 4-key constructor').toBeGreaterThan(0)
  }, 300_000)
})

// --- fast path and fallback ---------------------------------------------------------------------

const READERS_CARD = (tag: string) => `
  -- ${tag}
  function onStart(id)
    local results = {}
    for i, call in ipairs({
      function() return getFullChat(id) end,
      function() return getRecentChats(id, 5) end,
      function() return getChat(id, 0) end,
    }) do
      results[i] = tostring(pcall(call))
    end
    return table.concat(results, '|')
  end
`

describe('fast path and fallback (measured counters)', () => {
  beforeEach(() => {
    flag.measure = true
  })

  test('an eligible chat takes the rows path for all three readers and calls no main', async () => {
    const res = await runCard(READERS_CARD(nextTag('fast')), ELIGIBLE_LIST)
    expect(res).toBe('true|true|true')
    for (const name of ['getFullChat', 'getRecentChats', 'getChat']) {
      expect(entryOf(name)?.count, name).toBe(1)
      expect(entryOf(`${name}Rows`)?.count, `${name}Rows`).toBe(1)
      expect(entryOf(`${name}Main`), `${name}Main`).toBeUndefined()
    }
  })

  test.each(ODD_CLASSES.map(({ name, message }) => [name, message] as const))(
    'an odd message (%s) sends every reader to its JSON main',
    async (_name, message) => {
      const res = await runCard(READERS_CARD(nextTag('fallback')), [message])
      expect(res).toBe('true|true|true')
      for (const name of ['getFullChat', 'getRecentChats', 'getChat']) {
        expect(entryOf(`${name}Main`)?.count, `${name}Main`).toBe(1)
      }
    },
  )

  test('a mixed chat falls back for the whole list but getChat of an eligible index stays on the rows path', async () => {
    const res = await runCard(READERS_CARD(nextTag('mixed')), [MESSAGES[0], withField('time', Number.NaN)])
    expect(res).toBe('true|true|true')
    expect(entryOf('getFullChatMain')?.count).toBe(1)
    expect(entryOf('getRecentChatsMain')?.count).toBe(1)
    expect(entryOf('getChatMain')).toBeUndefined()
    expect(entryOf('getChatRows')?.count).toBe(1)
  })

  test('a null entry and a hole fall back, and the main decides whether the call throws', async () => {
    const nullRes = await runCard(READERS_CARD(nextTag('null entry')), [MESSAGES[0], null])
    // Both mains throw on a null entry; getChat(0) selects the first message and is fine.
    expect(nullRes).toBe('false|false|true')
    resetRing()
    const holeRes = await runCard(READERS_CARD(nextTag('hole')), HOLEY)
    expect(holeRes).toBe('true|true|true')
    expect(entryOf('getFullChatMain')?.count).toBe(1)
  })
})

// --- pinned selection edges ---------------------------------------------------------------------

// Messages rendered as `role:data:time[:chatId]`, `nil` for a missing getChat result.
const SHOW = String.raw`
  local function show(list)
    local out = {}
    for i, m in ipairs(list) do
      out[i] = m.role .. ':' .. m.data .. ':' .. m.time .. (m.chatId and (':' .. m.chatId) or '')
    end
    return '[' .. table.concat(out, ',') .. ']'
  end
  local function one(m)
    if m == nil then return 'nil' end
    return show({m})
  end
`

const FIRST = 'user:first:1'
const SECOND = 'char:second:2:c2'
const THIRD = 'user:third:3'

describe('selection edges and main output', () => {
  test('getChat selects like Array.prototype.at, with nil as 0 and a float truncated', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('getChat edges')}
        ${SHOW}
        function onStart(id)
          local out = {}
          for i, index in ipairs({0, 1, -1, -3, 3, 6, -4, 1.5}) do out[i] = one(getChat(id, index)) end
          out[#out + 1] = one(getChat(id, nil))
          return table.concat(out, ' ')
        end
      `,
      MESSAGES,
    )
    expect(res).toBe([FIRST, SECOND, THIRD, FIRST, 'nil', 'nil', 'nil', SECOND, FIRST].map((v) => (v === 'nil' ? v : `[${v}]`)).join(' '))
  })

  test('getRecentChats clamps the count like the main: negatives, floats, nil, strings and NaN', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('recent edges')}
        ${SHOW}
        function onStart(id)
          local out = {}
          for i, count in ipairs({0, 1, 2, 3, 8, -1, 1.5}) do out[i] = show(getRecentChats(id, count)) end
          out[#out + 1] = show(getRecentChats(id, nil))
          out[#out + 1] = show(getRecentChats(id, '2'))
          out[#out + 1] = show(getRecentChats(id, 0 / 0))
          return table.concat(out, ' ')
        end
      `,
      MESSAGES,
    )
    const all = `[${FIRST},${SECOND},${THIRD}]`
    expect(res).toBe(
      ['[]', `[${THIRD}]`, `[${SECOND},${THIRD}]`, all, all, '[]', `[${THIRD}]`, '[]', `[${SECOND},${THIRD}]`, '[]'].join(' '),
    )
  })

  test('an empty chat and no current chat read as an empty list and nil', async () => {
    const card = (label: string) => String.raw`
      -- ${nextTag(label)}
      ${SHOW}
      function onStart(id)
        return table.concat({show(getFullChat(id)), show(getRecentChats(id, 3)), one(getChat(id, 0)), getFullChatMain(id), getRecentChatsMain(id, 3), getChatMain(id, 0)}, ' ')
      end
    `
    expect(await runCard(card('empty'), [])).toBe('[] [] nil [] [] null')
    expect(await runCard(card('no chat'), undefined)).toBe('[] [] nil [] [] null')
  })

  test('the mains keep their literal JSON output', async () => {
    const res = await runCard(
      `-- ${nextTag('main output')}
      function onStart(id)
        return table.concat({getFullChatMain(id), getRecentChatsMain(id, 2), getChatMain(id, 1), getChatMain(id, 3)}, '\\n')
      end`,
      MESSAGES,
    )
    expect(res).toBe(
      [
        '[{"role":"user","data":"first","time":1},{"role":"char","data":"second","time":2,"chatId":"c2"},{"role":"user","data":"third","time":3}]',
        '[{"role":"char","data":"second","time":2,"chatId":"c2"},{"role":"user","data":"third","time":3}]',
        '{"role":"char","data":"second","time":2,"chatId":"c2"}',
        'null',
      ].join('\n'),
    )
  })
})

// --- fresh tables -------------------------------------------------------------------------------

describe('fresh tables', () => {
  test('each call returns new tables and a mutation does not reach the next call', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('fresh')}
        function onStart(id)
          local checks = {}
          local a = getFullChat(id)
          local b = getFullChat(id)
          checks[#checks + 1] = tostring(a ~= b and a[1] ~= b[1])
          a[1].data = 'mutated'
          a[2].chatId = nil
          local c = getFullChat(id)
          checks[#checks + 1] = c[1].data .. '/' .. tostring(c[2].chatId)
          local r1 = getRecentChats(id, 2)
          r1[1].data = 'mutated'
          checks[#checks + 1] = getRecentChats(id, 2)[1].data
          local g1 = getChat(id, 1)
          g1.data = 'mutated'
          g1.chatId = nil
          local g2 = getChat(id, 1)
          checks[#checks + 1] = tostring(g1 ~= g2) .. '/' .. g2.data .. '/' .. tostring(g2.chatId)
          return table.concat(checks, '|')
        end
      `,
      MESSAGES,
    )
    expect(res).toBe('true|first/c2|second|true/second/c2')
  })
})

// --- overrides ----------------------------------------------------------------------------------

describe('card overrides of the globals a reader looks up at call time', () => {
  test('a replaced main is used by its reader', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('override main')}
        function onStart(id)
          getFullChatMain = function() return '[{"role":"x","data":"full override","time":9}]' end
          getRecentChatsMain = function() return '[{"role":"x","data":"recent override","time":9}]' end
          getChatMain = function() return '{"role":"x","data":"one override","time":9}' end
          return getFullChat(id)[1].data .. '|' .. getRecentChats(id, 1)[1].data .. '|' .. getChat(id, 0).data
        end
      `,
      MESSAGES,
    )
    expect(res).toBe('full override|recent override|one override')
  })

  test('a replaced json.decode is used by all three readers', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('override decode')}
        function onStart(id)
          json.decode = function(s) return {'custom'} end
          return getFullChat(id)[1] .. '|' .. getRecentChats(id, 1)[1] .. '|' .. getChat(id, 0)[1]
        end
      `,
      MESSAGES,
    )
    expect(res).toBe('custom|custom|custom')
  })

  test('a replaced json table is used by all three readers', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('override json')}
        function onStart(id)
          json = {decode = function(s) return {'swapped'} end}
          return getFullChat(id)[1] .. '|' .. getRecentChats(id, 1)[1] .. '|' .. getChat(id, 0)[1]
        end
      `,
      MESSAGES,
    )
    expect(res).toBe('swapped|swapped|swapped')
  })

  test('a removed main raises the nil-call error of the global', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('nil main')}
        function onStart(id)
          getChatMain = nil
          local ok, err = pcall(getChat, id, 0)
          return tostring(ok) .. '|' .. tostring(err)
        end
      `,
      MESSAGES,
    )
    expect(res).toMatch(/^false\|.*attempt to call a nil value \(global 'getChatMain'\)$/)
  })

  test('a removed json raises the nil-index error of the global', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('nil json')}
        function onStart(id)
          json = nil
          local ok, err = pcall(getFullChat, id)
          return tostring(ok) .. '|' .. tostring(err)
        end
      `,
      MESSAGES,
    )
    expect(res).toMatch(/^false\|.*attempt to index a nil value \(global 'json'\)$/)
  })
})

// --- hidden rows globals ------------------------------------------------------------------------

describe('hidden rows globals', () => {
  test('card code sees none of the rows globals', async () => {
    const res = await runCard(
      String.raw`
        -- ${nextTag('hidden')}
        function onStart(id)
          local found = false
          for k in pairs(_G) do
            if tostring(k):find('^__risuChatRows') then found = true end
          end
          return tostring(found) .. '|' .. type(__risuChatRowsAt) .. '|' .. type(__risuChatRowsRecent) .. '|' .. type(__risuChatRowsFull)
        end
      `,
      MESSAGES,
    )
    expect(res).toBe('false|nil|nil|nil')
  })
})

// --- the encoder seam ---------------------------------------------------------------------------

describe('chatRowsOf', () => {
  test('encodes eligible messages as flat rows with false for an absent chatId', () => {
    expect(chatRowsOf([])).toEqual([])
    expect(chatRowsOf(MESSAGES)).toEqual(['user', 'first', 1, false, 'char', 'second', 2, 'c2', 'user', 'third', 3, false])
    expect(
      chatRowsOf([
        { role: 'user', data: 'no time' },
        { role: 'char', data: 'empty id', time: 2.5, chatId: '' },
        { role: 'char', data: 'safe max', time: 2 ** 53 - 1, chatId: 'k', extra: 1 },
        { role: 'user', data: '한국어 😀', time: -(2 ** 53 - 1), chatId: undefined },
      ]),
    ).toEqual(['user', 'no time', 0, false, 'char', 'empty id', 2.5, false, 'char', 'safe max', 2 ** 53 - 1, 'k', 'user', '한국어 😀', -(2 ** 53 - 1), false])
  })

  test.each(ODD_CLASSES.map(({ name, message }) => [name, message] as const))('returns false for %s', (_name, message) => {
    expect(chatRowsOf([message])).toBe(false)
    expect(chatRowsOf([MESSAGES[0], message, MESSAGES[2]])).toBe(false)
  })

  test('returns false for a null entry, a non-object entry and a hole', () => {
    expect(chatRowsOf([null])).toBe(false)
    expect(chatRowsOf([undefined])).toBe(false)
    expect(chatRowsOf(['text'])).toBe(false)
    expect(chatRowsOf(HOLEY)).toBe(false)
  })

  test('a valid surrogate pair is accepted', () => {
    expect(chatRowsOf([{ role: 'user', data: 'a😀b', time: 1 }])).toEqual(['user', 'a😀b', 1, false])
  })
})

// --- the readers after an idle release ----------------------------------------------------------

// An array at the top level, so `json.encode` order does not depend on a table's hash seed.
const TT3_CARD = `function onStart(id) return json.encode({getFullChat(id), getRecentChats(id, 5), getChat(id, 0)}) end -- TT3 parity`

describe('readers after an idle release (TL-2)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  // Compares parsed values: pairs() order differs between any two engines, so the encoded text may too.
  // Compatibility guard: the parity assertion passes without a release, too; the `engine:create` count shows that
  // the second pair of runs built a new engine, and the rebuilt json.lua mount is what `json.encode` needs.
  test('TT3 the fast path and the JSON main path return the same values from a rebuilt engine', async () => {
    flag.measure = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })
    const cases: { messages: Msg[], first: number }[] = [
      { messages: ELIGIBLE_LIST, first: ELIGIBLE_LIST.length },
      { messages: [withField('time', 1e20)], first: 1 },
    ]
    const before: unknown[] = []
    for (const { messages } of cases) {
      before.push(await runCard(TT3_CARD, messages))
    }
    vi.advanceTimersByTime(300000 + 1)
    resetRing()
    const after: unknown[] = []
    for (const { messages } of cases) {
      after.push(await runCard(TT3_CARD, messages))
    }
    expect(entryOf('engine:create')?.count ?? 0).toBeGreaterThanOrEqual(1)
    cases.forEach(({ first }, i) => {
      expect(typeof before[i]).toBe('string')
      expect(typeof after[i]).toBe('string')
      const parsed = JSON.parse(after[i] as string) as unknown[][]
      expect(parsed).toHaveLength(3)
      expect(parsed[0]).toHaveLength(first)
      expect(parsed).toEqual(JSON.parse(before[i] as string))
    })
  })
})
