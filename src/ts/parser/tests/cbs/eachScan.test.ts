import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { risuChatParser } from '../../parser.svelte'
import { resetChatVariables } from './lib'

//#region module mocks

vi.mock(
  import('../../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({}),
      getDatabase: () => ({}),
    }) as typeof import('../../../storage/database.svelte'),
)

vi.mock(import('../../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [
          {
            chatPage: 0,
            chats: [
              {
                scriptstate: {},
              },
            ],
            defaultVariables: '',
          },
        ],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: {
      selId: 0,
    },
    selectedCharID: writable(0),
  } as typeof import('../../../stores.svelte')
})

//#endregion

beforeEach(() => {
  vi.resetAllMocks()
  // The parser logs on every #func close and every call::.
  vi.spyOn(console, 'log').mockImplementation(() => {})
  resetChatVariables()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const parse = (tpl: string) => risuChatParser(tpl, { runVar: true })

// Work units: the summed lengths of the strings substring, slice and substr return while
// fn runs. A scan that copies the consumed prefix or the unread tail on every #each close
// shows up here as input-size units per close.
function measureCopyUnits<T>(fn: () => T): { result: T, units: number } {
  const proto = String.prototype as unknown as Record<'substring' | 'slice' | 'substr', (...a: number[]) => string>
  const names = ['substring', 'slice', 'substr'] as const
  const originals = names.map((n) => proto[n])
  let units = 0
  names.forEach((n, i) => {
    proto[n] = function (this: string, ...a: number[]) {
      const out = originals[i].apply(this, a)
      units += out.length
      return out
    }
  })
  try {
    const result = fn()
    return { result, units }
  } finally {
    names.forEach((n, i) => {
      proto[n] = originals[i]
    })
  }
}

describe('#each scan work', () => {
  const block = '{{#each [1] as j}}{{slot::j}}{{/each}}'

  test('R1: many closes after a long prefix stay linear', () => {
    const prefix = 'p'.repeat(50_000)
    const tpl = prefix + block.repeat(200)
    const { result, units } = measureCopyUnits(() => parse(tpl))
    expect(result).toBe(prefix + '1'.repeat(200))
    expect(units).toBeLessThanOrEqual(2 * (tpl.length + result.length))
  })

  test('R2: many closes before a long tail stay linear', () => {
    const tail = 't'.repeat(50_000)
    const tpl = block.repeat(200) + tail
    const { result, units } = measureCopyUnits(() => parse(tpl))
    expect(result).toBe('1'.repeat(200) + tail)
    expect(units).toBeLessThanOrEqual(2 * (tpl.length + result.length))
  })

  test('R3: nested closes inside expansions before a long tail stay linear', () => {
    const tail = 't'.repeat(50_000)
    const arr = JSON.stringify(Array.from({ length: 200 }, (_, i) => i + 1))
    const tpl = `{{#each ${arr} as a}}{{#each [1] as b}}x{{/each}}y{{/each}}` + tail
    const { result, units } = measureCopyUnits(() => parse(tpl))
    expect(result).toBe('xy'.repeat(200) + tail)
    expect(units).toBeLessThanOrEqual(2 * (tpl.length + result.length))
  })
})

describe('#each scan edges (compatibility guards, same result before and after)', () => {
  test('B1: expansion ending in { pairs with the next {', () => {
    expect(parse('{{#each ["{"] as x}}{{slot::x}}{{/each}}{trim:: a }}')).toBe('a')
  })
  test('B2: expansion ending in } closes the open frame', () => {
    expect(parse('{{trim:: a {{#each ["}"] as x}}{{slot::x}}{{/each}}}')).toBe('a')
  })

  test('B3: expansion # next to a closing }', () => {
    expect(parse('{#if 1\nA{{#each ["#"] as x}}{{slot::x}}{{/each}}}B')).toBe('AB')
  })

  test('B4: expansion { then #', () => {
    expect(parse('{{#each ["{"] as x}}{{slot::x}}{{/each}}#if 1\nZ#}')).toBe('Z')
  })

  test('B5: expansion followed by text', () => {
    expect(parse('A{{#each [1,2] as x}}{{slot::x}}{{/each}}B')).toBe('A12B')
  })

  test('B6: double edge: an inner expansion ending an outer one pairs its { with the next {, and pushes no empty remainder', () => {
    expect(parse('{{#each [1] as o}}{{#each ["{"] as x}}{{slot::x}}{{/each}}{{/each}}{trim:: a }}')).toBe('a')
  })

  test('B7: empty expansions before an edge-sensitive tail', () => {
    expect(parse('{{#each [] as x}}Q{{/each}}{{trim:: b }}')).toBe('b')
    expect(parse('{{#each [1] as x}}  \n {{/each}}{{trim:: b }}')).toBe('b')
  })

  test('B8: each at the end of the text', () => {
    expect(parse('X{{#each ["{"] as x}}{{slot::x}}{{/each}}')).toBe('X{')
    expect(parse('{{#each [1] as o}}{{#each [2] as x}}{{slot::x}}{{/each}}{{/each}}')).toBe('2')
  })

  test('B9: keep versus trim with edge whitespace', () => {
    expect(parse('{{#each::keep [1] as x}} {{slot::x}} {{/each}}B')).toBe(' 1 B')
    expect(parse('{{#each [1] as x}} {{slot::x}} {{/each}}B')).toBe('1B')
  })

  test('B10: compatibility header without as', () => {
    expect(parse('{{#each [1,2] x}}{{slot::x}}{{/each}}T')).toBe('12T')
    expect(parse('{{#each [1,2]}}x{{/each}}T')).toBe('T')
  })

  test('C1: call:: inside an expansion and #each inside a function body', () => {
    expect(parse('{{#func f}}{{#each [1,2] as x}}{{slot::x}}{{/each}}{{/func}}{{#each ["a","b"] as y}}[{{call::f}}{{slot::y}}]{{/each}}tail')).toBe('[12a][12b]tail')
  })

  test('C2: recursion limit from inside an expansion', () => {
    const out = parse('{{#func r}}{{call::r}}{{/func}}{{#each [1] as x}}{{call::r}}{{/each}}T')
    expect(out).toContain('Call stack limit reached')
    expect(out.endsWith('T')).toBe(true)
  })

  test('C3: return inside an expansion ends the parse', () => {
    expect(parse('{{#each [1,2] as x}}{{return::{{slot::x}}}}{{/each}}tail')).toBe('1')
  })

  test('C4: unterminated nests produced by an expansion are reassembled', () => {
    expect(parse('{{#each ["{","{q"] as x}}{{slot::x}}{{/each}}tail')).toBe('{{qtail')
    expect(parse('{{#each ["{","{","#if 1}","}"] as x}}{{slot::x}}{{/each}}body')).toBe('<body')
  })
  test('C5: random draws happen in text order', () => {
    const seq = [0.1, 0.5, 0.9]
    let i = 0
    vi.spyOn(Math, 'random').mockImplementation(() => seq[i++ % seq.length])
    expect(parse('{{#each [1,2,3] as x}}{{randint::1::1000}},{{/each}}')).toBe(
      [0.1, 0.5, 0.9].map((v) => String(Math.floor(v * 1000) + 1)).join(',') + ',',
    )
  })
})
