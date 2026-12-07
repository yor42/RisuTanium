import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { risuChatParser } from '../../parser.svelte'

//#region module mocks

const h = vi.hoisted(() => {
  const db = {
    username: 'Alice',
    characters: [
      {
        name: 'Chara',
        chatPage: 0,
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

/**
 * The second argument of `{{date}}` and `{{time}}` is a unix timestamp in
 * seconds, the unit `{{unixtime}}` returns. A missing, empty, `0` or
 * non-numeric value means the current moment.
 *
 * Labels: R = regression reproducer (fails on the pre-fix base),
 * G = compatibility guard (passes before and after).
 */

const parse = (s: string): string => risuChatParser(s, { chara: h.db.characters[0] as never, db: h.db as never })

// 2000-01-01T12:00:00Z: the year is 2000 in every time zone.
const Y2000 = 946728000
// 1940-01-01T12:00:00Z.
const Y1940 = -946728000

afterEach(() => {
  vi.useRealTimers()
})

describe('the date and time CBS functions read the second argument as unix seconds', () => {
  test('R D1 a unix-seconds timestamp formats to its own year', () => {
    expect(parse(`{{date::YYYY::${Y2000}}}`)).toBe('2000')
  })

  test('R D2 the X and x tokens give seconds and milliseconds of the timestamp', () => {
    expect(parse(`{{date::X::${Y2000}}}`)).toBe(`${Y2000}`)
    expect(parse(`{{date::x::${Y2000}}}`)).toBe(`${Y2000}000`)
  })

  test('R D3 time reads the argument the same way', () => {
    expect(parse(`{{time::X::${Y2000}}}`)).toBe(`${Y2000}`)
  })

  test('R D4 the value of {{unixtime}} round-trips through date', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2030-06-15T12:00:00Z'))
    expect(parse('{{date::YYYY::{{unixtime}}}}')).toBe('2030')
  })

  test('R D5 a negative timestamp is a date before 1970', () => {
    expect(parse(`{{date::YYYY::${Y1940}}}`)).toBe('1940')
  })

  test('G D6 a missing, empty, zero or non-numeric argument means now', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2030-06-15T12:00:00Z'))
    for (const tag of ['date::YYYY', 'date::YYYY::0', 'date::YYYY::abc', 'date::YYYY::', 'time::YYYY', 'time::YYYY::0', 'time::YYYY::abc', 'time::YYYY::']) {
      expect(parse(`{{${tag}}}`), tag).toBe('2030')
    }
  })
})
