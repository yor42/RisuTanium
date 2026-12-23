import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { risuChatParser, setParseEngineHook, type RisuChatParserArg } from '../../parser.svelte'

//#region module mocks

const h = vi.hoisted(() => {
  const db = {
    username: 'Alice',
    characters: [
      {
        name: 'Chara',
        chatPage: 0,
        desc: 'D:{{user}}',
        chats: [{ message: [], scriptstate: {} }],
        defaultVariables: '',
      },
    ],
    globalChatVariables: {},
    templateDefaultVariables: '',
  }
  return { db }
})

vi.mock(
  import('../../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => h.db.characters[0],
      getCurrentChat: () => h.db.characters[0].chats[0],
      getDatabase: () => h.db,
    }) as unknown as typeof import('../../../storage/database.svelte'),
)

vi.mock(import('../../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => {
  return {
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../../stores.svelte')
})

//#endregion

const fresh = (): RisuChatParserArg => ({ chara: h.db.characters[0] as never, db: h.db as never })

afterEach(() => setParseEngineHook(null))

// Pinned on the pre-seam parser: with no hook the exported entry is the fork, byte for byte.
const GOLDEN: [string, string][] = [
  ['', ''],
  ['plain', 'plain'],
  ['<user> {{char}}', 'Alice Chara'],
  ['{{description}}', 'D:Alice'],
  ['{{#func f}}[{{arg::1}}|{{user}}]{{/func}}{{call::f::x}}', '[x|Alice]'],
  ['{{settempvar::a::1}}{{? 1+2}}{{tempvar::a}}', '31'],
  ['{{#if 1}}y{{/if}}', 'y'],
  ['{{unknownmacro}}', '{{unknownmacro}}'],
  ['{#', '{{'],
]

// The depth each input leaves on a reused options object: nested parses count on the same object.
const DEPTH: Record<string, number> = {
  '{{#func f}}[{{arg::1}}|{{user}}]{{/func}}{{call::f::x}}': 2,
}
GOLDEN.forEach(([input]) => { DEPTH[input] ??= 1 })

describe('parser dispatcher seam', () => {
  test('T4a: without a hook the exported entry gives the pinned strings and counts depth once', () => {
    for (const [input, expected] of GOLDEN) {
      const arg = fresh()
      expect(risuChatParser(input, arg), JSON.stringify(input)).toBe(expected)
      expect(arg.callStack, JSON.stringify(input)).toBe(DEPTH[input])
    }
  })

  test('T4b: a hook that refuses or throws gives the same strings and depth as no hook', () => {
    const refusals: Array<() => string | null> = [() => null, () => { throw new Error('engine') }]
    for (const refuse of refusals) {
      setParseEngineHook(refuse)
      for (const [input, expected] of GOLDEN) {
        const arg = fresh()
        expect(risuChatParser(input, arg), JSON.stringify(input)).toBe(expected)
        expect(arg.callStack, JSON.stringify(input)).toBe(DEPTH[input])
        expect(arg.functions === undefined || arg.functions instanceof Map).toBe(true)
      }
    }
  })

  test('T1: nested {{call::}} and {{description}} never reach the hook', () => {
    const hook = vi.fn<(da: string) => string | null>(() => null)
    setParseEngineHook(hook)
    expect(risuChatParser('{{#func f}}[{{description}}]{{/func}}{{call::f}}{{description}}', fresh())).toBe('[D:Alice]D:Alice')
    expect(hook).toHaveBeenCalledTimes(1)
  })

  test('T2: an engine result leaves callStack at the fork depth; a refusal restores it to the fork depth', () => {
    setParseEngineHook(() => 'ENGINE')
    const arg = fresh()
    expect(risuChatParser('{{user}}', arg)).toBe('ENGINE')
    expect(arg.callStack).toBe(1)
    expect(risuChatParser('{{user}}', arg)).toBe('ENGINE')
    expect(arg.callStack).toBe(2)

    setParseEngineHook(() => null)
    const reused = fresh()
    for (let i = 1; i <= 3; i++) {
      expect(risuChatParser('{{user}}', reused)).toBe('Alice')
      expect(reused.callStack).toBe(i)
    }
  })

  test('T2: the fork depth limit applies on the engine path too, without calling the hook', () => {
    const hook = vi.fn<(da: string) => string | null>(() => 'ENGINE')
    setParseEngineHook(hook)
    const arg = { ...fresh(), callStack: 20 }
    expect(risuChatParser('{{user}}', arg)).toBe('ERROR: Call stack limit reached')
    expect(arg.callStack).toBe(21)
    expect(hook).not.toHaveBeenCalled()
  })

  test('T2: a refused attempt restores functions and the fork runs on the caller\'s own object', () => {
    const seen: RisuChatParserArg[] = []
    setParseEngineHook((_da, a) => {
      seen.push(a)
      a.functions = new Map()
      a.callStack = 99
      return null
    })
    const arg = fresh()
    expect(risuChatParser('{{#func f}}x{{/func}}{{call::f}}', arg)).toBe('x')
    expect(arg.callStack).toBe(2)
    expect(arg.functions).toBeInstanceOf(Map)
  })

  test('T3: the engine sees a copy of the options, never the caller\'s object', () => {
    let seen: RisuChatParserArg | undefined
    setParseEngineHook((_da, a) => {
      seen = a
      a.callStack = 50
      a.var = { x: 'changed' }
      return 'ENGINE'
    })
    const arg = fresh()
    risuChatParser('{{user}}', arg)
    expect(seen).not.toBe(arg)
    expect(arg.callStack).toBe(1)
    expect(arg.var).toBeUndefined()
  })

  test('T26a: non-string input goes to the fork first and never reaches the hook', () => {
    const hook = vi.fn<(da: string) => string | null>(() => 'ENGINE')
    setParseEngineHook(hook)
    expect(() => risuChatParser(['{{user}}'] as never)).toThrow(TypeError)
    expect(() => risuChatParser(undefined as never)).toThrow(TypeError)
    expect(hook).not.toHaveBeenCalled()
  })
})
