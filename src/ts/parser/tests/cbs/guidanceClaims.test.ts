import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { risuChatParser } from '../../parser.svelte'
import { splitSkillText } from '../../../skills/frontmatter'

//#region module mocks

const h = vi.hoisted(() => {
  const db = {
    username: 'Alice',
    characters: [
      {
        name: 'Chara',
        chatPage: 0,
        chats: [{ message: [], scriptstate: {} as Record<string, string> }],
        defaultVariables: '',
      },
    ],
    globalChatVariables: {} as Record<string, string>,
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

/**
 * The behaviours the CBS guidance (the cbs-basics skill, the generated
 * cbs-functions reference and the wiki pages) states as fact. A change to the
 * engine that breaks one of these makes that guidance wrong.
 *
 * Labels: G = guard (passes before and after the guidance edit), D = diagnostic
 * that pins a number the guidance quotes, R = regression reproducer for the
 * guidance text itself.
 */

type Options = { runVar?: boolean; rmVar?: boolean }

const chat = () => h.db.characters[0].chats[0]
const parse = (s: string, flags: Options = {}): string =>
  risuChatParser(s, { chara: h.db.characters[0] as never, db: h.db as never, ...flags } as never)

beforeEach(() => {
  chat().scriptstate = {}
  h.db.globalChatVariables = {}
})

describe('variable writes', () => {
  test('G W1 setvar writes only under runVar; rmVar removes the tag and writes nothing', () => {
    expect(parse('{{setvar::k::v}}x{{getvar::k}}', { runVar: true })).toBe('xv')
    expect(chat().scriptstate).toEqual({ $k: 'v' })

    chat().scriptstate = {}
    expect(parse('{{setvar::k::v}}x{{getvar::k}}')).toBe('{{setvar::k::v}}xnull')
    expect(chat().scriptstate).toEqual({})

    expect(parse('{{setvar::k::v}}x{{getvar::k}}', { rmVar: true })).toBe('xnull')
    expect(chat().scriptstate).toEqual({})
  })

  test('G W2 the untaken branch of a #when still runs; a false #if, #if_pure or legacy #when skips its tags', () => {
    expect(parse('{{#when 0}}{{settempvar::t::v}}{{/when}}{{tempvar::t}}')).toBe('v')
    for (const opener of ['#if 0', '#if_pure 0', '#when::legacy::0']) {
      expect(parse(`{{${opener}}}{{settempvar::t::v}}{{/}}{{tempvar::t}}`), opener).toBe('')
    }
  })

  test('G W2b a setvar in the untaken #when branch writes where writes run', () => {
    expect(parse('{{#when 0}}{{setvar::k::v}}{{/when}}x{{getvar::k}}', { runVar: true })).toBe('xv')
    expect(chat().scriptstate).toEqual({ $k: 'v' })
  })

  test('G W6 an unset getvar and getglobalvar read the text null', () => {
    expect(parse('{{getvar::nothing}}')).toBe('null')
    expect(parse('{{getglobalvar::nothing}}')).toBe('null')
  })
})

describe('functions and escapes', () => {
  test('G W3 #func, call and arg: arg 0 is the name, arg 1 the first value; an unknown call stays text', () => {
    expect(parse('{{#func f a}}[{{arg::0}}|{{arg::1}}]{{/func}}{{call::f::X}}')).toBe('[f|X]')
    expect(parse('{{call::g::X}}')).toBe('{{call::g::X}}')
  })

  test('G W4 {{// n}} is a comment that renders nothing; {{:}} and a plain func tag stay literal; dec is the escaped colon', () => {
    expect(parse('a{{// n}}b')).toBe('ab')
    expect(parse('a{{//}}b')).toBe('ab')
    expect(parse('a{{//n::x:y}}b')).toBe('ab')
    expect(parse('a{{// line one\nline two}}b')).toBe('ab')
    expect(parse('a{{// {{user}} says}}b')).toBe('ab')
    expect(parse('{{#escape}}{{// n}}{{/escape}}')).toContain('// n')
    expect(parse('{{:}}')).toBe('{{:}}')
    expect(parse('{{func::x}}')).toBe('{{func::x}}')
    expect(parse('{{dec}}')).toBe('\uE9BE')
  })

  test('G W5 cbr is backslash-n; with an argument it repeats its own tag text', () => {
    expect(parse('{{cbr}}')).toBe('\\n')
    expect(parse('{{cbr::3}}')).toBe('cbr::3cbr::3cbr::3')
    expect(parse('{{cbr::0}}')).toBe('cbr::0')
    expect(parse('{{cbr::-1}}')).toBe('cbr::-1')
    expect(parse('{{cbr::abc}}')).toBe('')
  })

  test('D W7 the call limit counts calls: 19 run in one text, the rest return the error', () => {
    const out = parse('{{#func f}}x{{/func}}' + '{{call::f}}'.repeat(22))
    expect(out).toBe('x'.repeat(19) + 'ERROR: Call stack limit reached'.repeat(3))
  })

  test('G W9 #code removes line breaks and tabs, then turns \\n into a line break', () => {
    expect(parse('{{#code}}a\\nb\tc\nd{{/code}}')).toBe('a\nbcd')
  })
})

describe('the cbs-basics text', () => {
  const files = import.meta.glob('../../../skills/bundled/cbs-basics/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const split = splitSkillText(Object.values(files)[0] ?? '')
  const body = 'body' in split ? split.body : ''

  test('R W8 the stale claims are gone from the body', () => {
    expect(body.length).toBeGreaterThan(0)
    expect(body).not.toMatch(/arg::0\}\}` replaced by the first value/)
    expect(body).not.toContain('while the prompt for a reply is built')
    expect(body).not.toContain('trims the edges and the start of each line')
    expect(body).not.toContain('levels of calls')
  })
})
