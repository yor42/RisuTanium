// @vitest-environment jsdom
/**
 * The memo's own bookkeeping as seen through `trimMarkdown`: what is stored, what is skipped as impure, and that a hit
 * really happened. These rows read the memo counters, so they run only with the memo; the output-equality rows live in
 * sanitizeMemo.test.ts.
 *
 * Labels: G = guard for a new invariant (not a reproducer: the counters do not exist on the base).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { ParseMarkdown, trimMarkdown, trimPurifiersForTests } from '../parser.svelte'
import { DBState } from '../../stores.svelte'
import { clearSanitizeMemo, sanitizeMemoStatsForTests } from '../sanitizeMemo'

//#region module mocks

const h = vi.hoisted(() => ({ userName: 'Alice' }))

vi.mock(
  import('../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({}),
      getCurrentChat: () => ({}),
      getDatabase: () => ({}),
    } as typeof import('../../storage/database.svelte'))
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../util'), async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getUserName: () => h.userName }
})

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [{ chatPage: 0, chats: [{}], defaultVariables: '' }],
        globalChatVariables: {} as Record<string, string>,
        templateDefaultVariables: '',
        hideAllImages: false,
        returnCSSError: false,
      },
    },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../stores.svelte')
})

//#endregion

type MutableDb = { hideAllImages: boolean }
const db = () => DBState.db as unknown as MutableDb

beforeEach(() => {
  clearSanitizeMemo()
})

afterEach(() => {
  vi.restoreAllMocks()
  db().hideAllImages = false
  h.userName = 'Alice'
})

const hex = (text: string) => Buffer.from(text).toString('hex')

async function styleInput(css: string, token?: string): Promise<string> {
  const out = await ParseMarkdown(`<style>${css}</style><div class="a">x</div>`, null, 'notrim')
  expect(out).toContain('<risu-style>')
  if (token !== undefined) {
    expect(out).toContain(hex(token))
  }
  return out
}

const fresh = (data: string, opts: { deferLargeAssetImages?: boolean } = {}) => trimMarkdown(data, { ...opts, memo: false })
const memo = (data: string, opts: { deferLargeAssetImages?: boolean } = {}) => trimMarkdown(data, { ...opts, memo: true })
const stats = sanitizeMemoStatsForTests

describe('a throwing sanitize stores nothing', () => {
  it('G T4c-g: the original error propagates, nothing is stored, and the next normal call stores once', () => {
    const x = '<i>t4cg</i>'
    const before = stats()
    const { html } = trimPurifiersForTests()
    vi.spyOn(html, 'sanitize').mockImplementationOnce(() => { throw new Error('t4c') })
    expect(() => memo(x)).toThrow('t4c')
    expect(stats().entries).toBe(0)
    expect(stats().stores).toBe(before.stores)
    memo(x)
    expect(stats().stores).toBe(before.stores + 1)
    memo(x)
    expect(stats().hits).toBe(before.hits + 1)
  })
})

describe('the first call stores and the second hits', () => {
  const corpus: { name: string, input: () => Promise<string> | string, purePairs: number }[] = [
    { name: 'plain', input: () => '<p>t6h plain</p>', purePairs: 4 },
    { name: 'style', input: () => styleInput('.t6h{color:red}'), purePairs: 4 },
    { name: 'img with src', input: () => '<img src="blob:https://x.invalid/t6h">', purePairs: 2 },
    { name: 'author deferred-src, no src', input: () => '<img alt="t6h" data-risu-deferred-src="https://x.invalid/t6h.png">', purePairs: 4 },
    { name: 'CBS style body', input: () => styleInput('.t6hc{color:{{getglobalvar::c}} }', '{{getglobalvar::c}}'), purePairs: 0 },
  ]

  it('G T6h: the hits equal the (item, flag pair) combinations whose first sanitize was pure', async () => {
    const before = stats()
    let expected = 0
    for (const item of corpus) {
      const input = await item.input()
      expected += item.purePairs
      for (const defer of [false, true]) {
        for (const hideAll of [false, true]) {
          db().hideAllImages = hideAll
          memo(input, { deferLargeAssetImages: defer })
          memo(input, { deferLargeAssetImages: defer })
        }
      }
    }
    expect(expected).toBe(14)
    expect(stats().hits - before.hits).toBe(expected)
    expect(stats().stores - before.stores).toBe(expected)
  })

  it('G T7b-s: both orders of the defer-flag rows store on the first call', () => {
    for (const [tag, order] of [['a1', [false, true]], ['b1', [true, false]]] as const) {
      const x = `<img alt="${tag}" data-risu-deferred-src="https://example.invalid/a.png">`
      const before = stats().stores
      memo(x, { deferLargeAssetImages: order[0] })
      expect(stats().stores).toBe(before + 1)
      expect(memo(x, { deferLargeAssetImages: order[1] })).toBe(fresh(x, { deferLargeAssetImages: order[1] }))
    }
  })
})

describe('a style body that CBS can change is never stored', () => {
  const impureBodies = [
    '.a{color:red}/*{{x*/',
    '.a{color:red}/*{#*/',
    '.a{color:red}/*<user>*/',
    '.a{color:red}/*<CHAR>*/',
    '.a{color:red}/*<bot>*/',
  ]

  it.each(impureBodies)('G T7f: %s is skipped as impure', async (css) => {
    const x = await styleInput(css)
    expect(fresh(x)).toContain('<style>')
    const before = stats()
    expect(memo(x)).toBe(fresh(x))
    expect(stats().stores).toBe(before.stores)
    expect(stats().impureSkips).toBe(before.impureSkips + 1)
  })

  it('G T7f control: a plain comment body is stored', async () => {
    const x = await styleInput('.a{color:red}/*plain*/')
    const before = stats()
    memo(x)
    expect(stats().stores).toBe(before.stores + 1)
    expect(stats().impureSkips).toBe(before.impureSkips)
  })
})

describe('only an opt-in call uses the memo', () => {
  it('G E5: a call without the option, or with an empty options object, neither stores nor hits', () => {
    const x = '<b>e5</b>'
    const before = stats()
    trimMarkdown(x)
    trimMarkdown(x, {})
    trimMarkdown(x)
    expect(stats().stores).toBe(before.stores)
    expect(stats().hits).toBe(before.hits)
  })

  it('G: an empty input is never stored', () => {
    const before = stats()
    expect(memo('')).toBe('')
    expect(stats().stores).toBe(before.stores)
    expect(stats().entries).toBe(before.entries)
  })
})
