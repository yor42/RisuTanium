import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import { risuChatParser, type RisuChatParserArg } from '../../parser.svelte'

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

// The engine is never initialised here, so every parse is the JS parser.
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

describe('the exported parser entry', () => {
  test('T4a: gives the pinned strings and counts depth on the caller\'s own object', () => {
    for (const [input, expected] of GOLDEN) {
      const arg = fresh()
      expect(risuChatParser(input, arg), JSON.stringify(input)).toBe(expected)
      expect(arg.callStack, JSON.stringify(input)).toBe(DEPTH[input])
    }
  })

  test('T26a: non-string input throws', () => {
    expect(() => risuChatParser(['{{user}}'] as never)).toThrow(TypeError)
    expect(() => risuChatParser(undefined as never)).toThrow(TypeError)
  })
})
