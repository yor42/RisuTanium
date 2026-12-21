// @vitest-environment jsdom
/**
 * `trimMarkdown` with `memo: true`: a memo call returns exactly what a fresh sanitize returns, and sanitizes an input at
 * most once while nothing it depends on changes. This file imports nothing from the memo module, so it runs on a base
 * without the memo (which ignores the option); each test uses inputs that are unique to it.
 *
 * Labels: R = regression reproducer (red on the base), G = guard (passes before and after).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { ParseMarkdown, trimMarkdown, trimPurifiersForTests } from '../parser.svelte'
import { DBState } from '../../stores.svelte'
import { forgetStoredAssetSizes, rememberWholeReadUrl, rememberWholeReadUrlOfSize } from '../../storage/assetUrlGate'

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

type MutableDb = { hideAllImages: boolean, returnCSSError: boolean, globalChatVariables: Record<string, string> }
const db = () => DBState.db as unknown as MutableDb

afterEach(() => {
  vi.restoreAllMocks()
  db().hideAllImages = false
  db().returnCSSError = false
  db().globalChatVariables = {}
  h.userName = 'Alice'
})

function spyPurifiers() {
  const { dom, html } = trimPurifiersForTests()
  return { dom: vi.spyOn(dom, 'sanitize'), html: vi.spyOn(html, 'sanitize') }
}

const hex = (text: string) => Buffer.from(text).toString('hex')

/** The producer of a style body: ParseMarkdown 'notrim' with no character keeps CBS tokens and role tags in the hex. */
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

describe('a memo call sanitizes an input once', () => {
  it('R T4: plain input', () => {
    const x = '<b>t4-plain</b>'
    const spies = spyPurifiers()
    const a = memo(x)
    const b = memo(x)
    expect(spies.html).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
    expect(a).toBe('<b>t4-plain</b>')
  })

  it('R T4: risu-style input', async () => {
    const x = await styleInput('.t4style{color:red}')
    const spies = spyPurifiers()
    const a = memo(x)
    const b = memo(x)
    expect(spies.dom).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
    expect(a).toContain('<style>')
  })

  it('R T4: ParseMarkdown back mode', async () => {
    const x = '<style>.t4back{color:red}</style><div class="t4back">x</div>'
    const spies = spyPurifiers()
    const a = await ParseMarkdown(x, null, 'back')
    const b = await ParseMarkdown(x, null, 'back')
    expect(spies.dom).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
    expect(a).toContain('<style>')
  })

  it('R T4b: a pure input is still stored after an impure registry sanitize', () => {
    const spies = spyPurifiers()
    memo('<img src="asset://t4b.png">', { deferLargeAssetImages: true })
    spies.html.mockClear()
    const a = memo('<b>t4b</b>')
    const b = memo('<b>t4b</b>')
    expect(spies.html).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
  })

  it('R T4b: a pure input is still stored after an impure CBS style sanitize', async () => {
    const impure = await styleInput('.t4b{color:{{getglobalvar::c}} }', '{{getglobalvar::c}}')
    const pure = await styleInput('.t4bpure{color:red}')
    const spies = spyPurifiers()
    memo(impure)
    spies.dom.mockClear()
    const a = memo(pure)
    const b = memo(pure)
    expect(spies.dom).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
  })

  it('R T4c: after a throwing sanitize the next memo calls are correct and the second is a hit', () => {
    const x = '<i>t4c</i>'
    const reference = fresh(x)
    const spies = spyPurifiers()
    spies.html.mockImplementationOnce(() => { throw new Error('t4c') })
    expect(() => memo(x)).toThrow('t4c')
    const a = memo(x)
    const b = memo(x)
    expect(a).toBe(reference)
    expect(b).toBe(reference)
    expect(spies.html).toHaveBeenCalledTimes(2)
  })
})

describe('a memo hit equals a fresh sanitize and is safe', () => {
  const corpus: { name: string, input: () => Promise<string> | string, safe: (out: string, hideAll: boolean) => void }[] = [
    { name: 'plain', input: () => '<p>t6 plain</p>', safe: (out) => expect(out).toContain('t6 plain') },
    {
      name: 'risu-style with CSS',
      input: () => styleInput('.t6css{color:red}'),
      safe: (out) => { expect(out).toContain('<style>'); expect(out).toContain('x-risu-t6css') },
    },
    { name: 'script', input: () => '<p>t6s</p><script>alert(6)</script>', safe: (out) => { expect(out).toContain('t6s'); expect(out).not.toContain('<script') } },
    { name: 'onerror', input: () => '<img src="x6.png" onerror="alert(6)">', safe: (out) => { expect(out).toContain('<img'); expect(out).not.toContain('onerror') } },
    { name: 'javascript href', input: () => '<a href="javascript:alert(6)">t6j</a>', safe: (out) => { expect(out).toContain('t6j'); expect(out).not.toContain('javascript:') } },
    { name: 'non-youtube iframe', input: () => '<iframe src="https://evil.invalid/t6"></iframe><p>t6i</p>', safe: (out) => { expect(out).toContain('t6i'); expect(out).not.toContain('<iframe') } },
    {
      name: 'risu-style inside an attribute',
      input: () => `<div title='<risu-style>${hex('.t6attr{color:red}')}</risu-style>'>t6a</div>`,
      safe: (out) => { expect(out).toContain('t6a'); expect(out).not.toMatch(/<style/) },
    },
    {
      name: 'style containing a closing style tag',
      input: () => `<risu-style>${hex('.t6end{content:"</style><b>t6</b>"}')}</risu-style>`,
      safe: (out) => { expect(out).toContain('<\\/style'); expect(out).not.toContain('</style><b>') },
    },
    { name: 'svg', input: () => '<svg><circle r="4"/></svg><p>t6svg</p>', safe: (out) => { expect(out).toContain('<circle'); expect(out).toContain('t6svg') } },
    { name: 'blob src', input: () => '<img src="blob:https://x.invalid/t6blob">', safe: (out, hideAll) => expect(out).toContain(hideAll ? 'data:image/svg+xml,' : 'blob:https://x.invalid/t6blob') },
    { name: 'asset src', input: () => '<img src="asset://t6asset.png">', safe: (out, hideAll) => expect(out).toContain(hideAll ? 'data:image/svg+xml,' : 'asset://t6asset.png') },
    { name: 'author deferred-src', input: () => '<img alt="t6d" data-risu-deferred-src="https://x.invalid/t6.png">', safe: (out, hideAll) => expect(out).toContain(hideAll ? 'data-risu-hidden-image' : 't6d') },
  ]

  it('G T6: every corpus item and flag pair gives equal memo, memo and fresh outputs', async () => {
    for (const item of corpus) {
      const input = await item.input()
      for (const defer of [false, true]) {
        for (const hideAll of [false, true]) {
          db().hideAllImages = hideAll
          const out1 = memo(input, { deferLargeAssetImages: defer })
          const out2 = memo(input, { deferLargeAssetImages: defer })
          const out3 = fresh(input, { deferLargeAssetImages: defer })
          expect(out1, `${item.name} ${defer} ${hideAll}`).toBe(out3)
          expect(out2, `${item.name} ${defer} ${hideAll}`).toBe(out3)
          item.safe(out1, hideAll)
        }
      }
    }
  })
})

describe('what a stored output depends on changes the result', () => {
  const body = '<img src="https://example.invalid/a.png"><div style="background-image:url(https://example.invalid/b.png)">t7a</div>'

  it('G T7a: hideAllImages false, true, false', () => {
    for (const hideAll of [false, true, false]) {
      db().hideAllImages = hideAll
      const out = memo(body)
      expect(out).toBe(fresh(body))
      expect(out.includes('data:image/svg+xml,')).toBe(hideAll)
    }
  })

  it('G T7c: with hideAllImages on, the painted scheme is part of the key', () => {
    const setScheme = (darkbg: string) => { (DBState.db as unknown as { colorScheme: { darkbg: string } }).colorScheme = { darkbg } }
    const x = '<img src="https://example.invalid/t7c.png">'
    db().hideAllImages = true
    try {
      setScheme('#112233')
      expect(decodeURIComponent(memo(x))).toContain('#112233')
      setScheme('#445566')
      const out = memo(x)
      expect(out).toBe(fresh(x))
      expect(decodeURIComponent(out)).toContain('#445566')
      expect(decodeURIComponent(out)).not.toContain('#112233')
    } finally {
      delete (DBState.db as unknown as { colorScheme?: unknown }).colorScheme
    }
  })

  it('G T7b-1: the defer flag is part of the key (pure under both flags)', () => {
    const make = (tag: string) => `<img alt="${tag}" data-risu-deferred-src="https://example.invalid/a.png">`
    const a1 = make('a1')
    expect(fresh(a1)).toContain('data-risu-deferred-src')
    expect(fresh(a1, { deferLargeAssetImages: true })).not.toContain('data-risu-deferred-src')
    for (const defer of [false, true]) {
      expect(memo(a1, { deferLargeAssetImages: defer })).toBe(fresh(a1, { deferLargeAssetImages: defer }))
    }
    const b1 = make('b1')
    for (const defer of [true, false]) {
      expect(memo(b1, { deferLargeAssetImages: defer })).toBe(fresh(b1, { deferLargeAssetImages: defer }))
    }
  })

  it('G T7b-2: a large asset image under defer true then false', () => {
    const url = 'blob:https://x.invalid/t7b2'
    rememberWholeReadUrlOfSize(url, 'k-t7b2', 8 * 1024 * 1024)
    try {
      const x = `<img src="${url}">`
      expect(fresh(x, { deferLargeAssetImages: true })).toContain('data-risu-deferred-src')
      for (const defer of [true, false]) {
        expect(memo(x, { deferLargeAssetImages: defer })).toBe(fresh(x, { deferLargeAssetImages: defer }))
      }
    } finally {
      forgetStoredAssetSizes(['k-t7b2'])
    }
  })

  it('G T7c: a registry size change gives the fresh result', () => {
    const url = 'blob:https://x.invalid/t7c'
    const x = `<img src="${url}">`
    const defer = { deferLargeAssetImages: true }
    const unknown = memo(x, defer)
    expect(unknown).toBe(fresh(x, defer))
    expect(unknown).not.toContain('data-risu-deferred-src')
    rememberWholeReadUrl(url, 'k-t7c')
    rememberWholeReadUrlOfSize(url, 'k-t7c', 8 * 1024 * 1024)
    try {
      const known = memo(x, defer)
      expect(known).toBe(fresh(x, defer))
      expect(known).toContain('data-risu-deferred-src')
    } finally {
      forgetStoredAssetSizes(['k-t7c'])
    }
    const forgotten = memo(x, defer)
    expect(forgotten).toBe(fresh(x, defer))
    expect(forgotten).not.toContain('data-risu-deferred-src')
  })

  it('G T7d: a CBS variable used in a style body gives the fresh result', async () => {
    const x = await styleInput('.t7d{color:{{getglobalvar::c}} }', '{{getglobalvar::c}}')
    db().globalChatVariables = { c: 'red' }
    const red = memo(x)
    expect(red).toContain('red')
    db().globalChatVariables = { c: 'blue' }
    const blue = memo(x)
    expect(blue).toContain('blue')
    expect(blue).toBe(fresh(x))
  })

  it.each(['<user>', '<USER>'])('G T7d-role: the user name behind %s in a style body gives the fresh result', async (tag) => {
    const x = await styleInput(`.t7r${tag === '<user>' ? 'a' : 'b'}::after{content:"${tag}"}`, tag)
    h.userName = 'Alice'
    const first = memo(x)
    expect(first).toContain('Alice')
    h.userName = 'Bob'
    const second = memo(x)
    expect(second).toContain('Bob')
    expect(second).not.toContain('Alice')
    expect(second).toBe(fresh(x))
  })

  it('G T7e: the returnCSSError flag gives the fresh result for a CSS failure', async () => {
    const x = await styleInput('.t7e{color:red')
    db().returnCSSError = false
    const quiet = memo(x)
    expect(quiet).not.toContain('CSS ERROR')
    expect(quiet).toBe(fresh(x))
    db().returnCSSError = true
    const loud = memo(x)
    expect(loud).toContain('CSS ERROR')
    expect(loud).toBe(fresh(x))
  })
})

describe('the key is the full input string', () => {
  const memoPair = (first: string, second: string) => {
    const a = memo(first)
    const b = memo(second)
    expect(a).toBe(fresh(first))
    expect(b).toBe(fresh(second))
    expect(a).not.toBe(b)
  }

  it('G T8: inputs of equal length that differ in the last character', () => {
    memoPair('a'.repeat(99_999) + 'x', 'a'.repeat(99_999) + 'y')
  })

  it('G T8: inputs of equal length that differ in the middle character', () => {
    memoPair('a'.repeat(50_000) + 'x' + 'a'.repeat(49_999), 'a'.repeat(50_000) + 'y' + 'a'.repeat(49_999))
  })
})
