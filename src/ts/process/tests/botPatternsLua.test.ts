// @vitest-environment node
/**
 * The Lua handlers the bot-patterns skill ships. The code is read from the skill body and run in the real Lua engine
 * through `runScripted`, with the chat variables and the redraw request recorded, so a handler that stops doing what
 * the skill says (or a skill text without its handlers) fails here.
 *
 * Labels: R = regression reproducer for the skill text (fails when the handlers are missing or wrong).
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { splitSkillText } from '../../skills/frontmatter'

vi.mock('../../parser/parser.svelte', () => ({
  hasher: vi.fn(),
  risuChatParser: vi.fn(),
}))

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

const redraws = vi.hoisted(() => ({ count: 0 }))
vi.mock('../softRedraw', () => ({
  redrawGuiSoft: () => { redraws.count++ },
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

let runScripted: typeof import('../scriptings').runScripted

beforeAll(async () => {
  const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  const scriptings = await import('../scriptings')
  runScripted = scriptings.runScripted
})

const files = import.meta.glob('../../skills/bundled/bot-patterns/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const split = splitSkillText(Object.values(files)[0] ?? '')
const body = 'body' in split ? split.body : ''
const code = [...body.matchAll(/```lua\n([\s\S]*?)\n```/g)].map((match) => match[1]).join('\n')

let vars: Record<string, string> = {}
let writes: [string, string][] = []

beforeEach(() => {
  vars = {}
  writes = []
  redraws.count = 0
})

const dispatch = (mode: 'onButtonClick' | 'onFormSubmit', data: string, meta: object = {}) =>
  runScripted(code, {
    char: {} as never,
    chat: { message: [] } as never,
    data,
    meta,
    setVar: (key: string, value: string) => { writes.push([key, value]); vars[key] = value },
    getVar: (key: string) => vars[key] ?? 'null',
    mode,
  })

describe('the Lua handlers of the bot-patterns skill', () => {
  test('R6 the skill body ships both handlers in lua fences', () => {
    expect(body.length).toBeGreaterThan(0)
    expect(code).toContain('function onButtonClick(')
    expect(code).toContain('function onFormSubmit(')
  })

  test('R6 the heal button adds one to hp and asks for a redraw', async () => {
    expect(code.length).toBeGreaterThan(0)
    vars = { hp: '4' }
    await dispatch('onButtonClick', 'heal')
    expect(writes).toEqual([['hp', '5']])
    expect(redraws.count).toBe(1)
  })

  test('R6 an unset hp reads as the text null and counts as zero', async () => {
    expect(code.length).toBeGreaterThan(0)
    await dispatch('onButtonClick', 'heal')
    expect(writes).toEqual([['hp', '1']])
    expect(redraws.count).toBe(1)
  })

  test('R6 a button with another id writes nothing and asks for no redraw', async () => {
    expect(code.length).toBeGreaterThan(0)
    await dispatch('onButtonClick', 'other')
    expect(writes).toEqual([])
    expect(redraws.count).toBe(0)
  })

  test('R6 the profile form stores the name and joins a repeated field into a list', async () => {
    expect(code.length).toBeGreaterThan(0)
    await dispatch('onFormSubmit', 'profile', { data: { name: 'Ann', pick: ['a', 'b'] } })
    expect(writes).toEqual([['player_name', 'Ann'], ['picks', 'a,b']])
    expect(redraws.count).toBe(1)
  })

  test('R6 a single ticked box arrives as text and is stored as a one item list', async () => {
    expect(code.length).toBeGreaterThan(0)
    await dispatch('onFormSubmit', 'profile', { data: { name: 'Ann', pick: 'a' } })
    expect(writes).toEqual([['player_name', 'Ann'], ['picks', 'a']])
  })

  test('R6 a form with no ticked box leaves picks unwritten', async () => {
    expect(code.length).toBeGreaterThan(0)
    await dispatch('onFormSubmit', 'profile', { data: { name: 'Ann' } })
    expect(writes).toEqual([['player_name', 'Ann']])
  })

  test('R6 a form with another key writes nothing and asks for no redraw', async () => {
    expect(code.length).toBeGreaterThan(0)
    await dispatch('onFormSubmit', 'other', { data: { name: 'Ann' } })
    expect(writes).toEqual([])
    expect(redraws.count).toBe(0)
  })
})
