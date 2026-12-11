// @vitest-environment jsdom
// MEASURE is true under vitest because import.meta.env.DEV is true; the first test asserts it, so a run where it is
// false fails loudly instead of passing vacuously.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { ParseMarkdown, trimMarkdown } from '../parser.svelte'
import { memoVerifyEnabled, noteMemoMismatch, noteSanitize, noteSanitizeSuperseded, type SanitizeHandle, type SanitizeSource } from '../sanitizeMeasure'
import { MEASURE } from '../../process/memory/measureFlag'

//#region module mocks

vi.mock(
  import('../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({}),
      getDatabase: () => ({}),
    } as typeof import('../../storage/database.svelte'))
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [
          {
            chatPage: 0,
            chats: [{}],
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
  } as typeof import('../../stores.svelte')
})

//#endregion

type Holder = { __risuSanitize?: SanitizeHandle }

function freshTarget(): Holder {
  const target: Holder = {}
  noteSanitize('other', '', 0, false, false, target)
  target.__risuSanitize!.reset()
  return target
}

describe('noteSanitize counter', () => {
  beforeEach(() => {
    const target: Holder = {}
    noteSanitize('other', '', 0, false, false, target)
    target.__risuSanitize!.reset()
  })

  it('runs under vitest (MEASURE is true)', () => {
    expect(MEASURE).toBe(true)
    expect(import.meta.env.DEV).toBe(true)
  })

  it('keeps per-source count, ms, chars, risu-style and deferred totals', () => {
    const target = freshTarget()
    noteSanitize('row-run', 'abc', 2, false, false, target)
    noteSanitize('row-run', 'abcde', 3, true, true, target)
    noteSanitize('stream', 'zz', 1, false, true, target)
    const snap = target.__risuSanitize!.snapshot()
    expect(snap.map((s) => s.source).sort()).toEqual(['row-run', 'stream'])
    const row = snap.find((s) => s.source === 'row-run')!
    expect(row).toMatchObject({ count: 2, ms: 5, chars: 8, risuStyleCount: 1, risuStyleMs: 3, deferredCount: 1, repeatCount: 0, emptyCount: 0 })
    const stream = snap.find((s) => s.source === 'stream')!
    expect(stream).toMatchObject({ count: 1, ms: 1, chars: 2, risuStyleCount: 0, deferredCount: 1 })
  })

  it('counts a repeated input across sources once per repeat and empty inputs', () => {
    const target = freshTarget()
    noteSanitize('row-run', 'same', 1, false, false, target)
    noteSanitize('stream', 'same', 1, false, false, target)
    noteSanitize('row-empty', '', 0, false, false, target)
    const snap = target.__risuSanitize!.snapshot()
    expect(snap.find((s) => s.source === 'stream')!.repeatCount).toBe(1)
    expect(snap.find((s) => s.source === 'row-run')!.repeatCount).toBe(0)
    expect(snap.find((s) => s.source === 'row-empty')!.emptyCount).toBe(1)
  })

  it('evicts the oldest remembered input past the FIFO cap', () => {
    const target = freshTarget()
    noteSanitize('parse', 'first', 0, false, false, target)
    for (let i = 0; i < 2000; i++) {
      noteSanitize('parse', `filler-${i}`, 0, false, false, target)
    }
    noteSanitize('parse', 'first', 0, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0].repeatCount).toBe(0)
    noteSanitize('parse', 'filler-1999', 0, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0].repeatCount).toBe(1)
  })

  it('evicts the oldest remembered inputs by total characters, not by count', () => {
    const target = freshTarget()
    const a = 'a'.repeat(1_700_000)
    const b = 'b'.repeat(1_700_000)
    const c = 'c'.repeat(1_700_000)
    noteSanitize('parse', a, 0, false, false, target)
    noteSanitize('parse', b, 0, false, false, target)
    noteSanitize('parse', c, 0, false, false, target)
    noteSanitize('parse', a, 0, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0].repeatCount).toBe(0)
    noteSanitize('parse', c, 0, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0].repeatCount).toBe(1)
  })

  it('counts an input longer than the character cap but never reports it as a repeat', () => {
    const target = freshTarget()
    const huge = 'h'.repeat(4_000_001)
    noteSanitize('parse', huge, 0, false, false, target)
    noteSanitize('parse', huge, 0, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0]).toMatchObject({ count: 2, chars: 8_000_002, repeatCount: 0 })
  })

  it('reset clears the retained character total', () => {
    const target = freshTarget()
    const big = 'q'.repeat(3_000_000)
    noteSanitize('parse', big, 0, false, false, target)
    target.__risuSanitize!.reset()
    noteSanitize('parse', big, 0, false, false, target)
    noteSanitize('parse', big, 0, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0]).toMatchObject({ count: 2, repeatCount: 1 })
  })

  it('reset clears totals and the remembered inputs', () => {
    const target = freshTarget()
    noteSanitize('parse', 'x', 1, false, false, target)
    target.__risuSanitize!.reset()
    expect(target.__risuSanitize!.snapshot()).toEqual([])
    noteSanitize('parse', 'x', 1, false, false, target)
    expect(target.__risuSanitize!.snapshot()[0].repeatCount).toBe(0)
  })

  it('a skipped superseded sanitize raises only supersededCount and its row stays in the snapshot', () => {
    const target = freshTarget()
    noteSanitizeSuperseded('parse', target)
    noteSanitizeSuperseded('parse', target)
    noteSanitize('row-run', 'abc', 1, false, false, target)
    const snap = target.__risuSanitize!.snapshot()
    expect(snap.find((s) => s.source === 'parse')).toMatchObject({ count: 0, chars: 0, supersededCount: 2 })
    expect(snap.find((s) => s.source === 'row-run')).toMatchObject({ count: 1, supersededCount: 0 })
  })

  it('a memo hit raises memoHitCount and memoHitMs on top of the call totals, and a mismatch is counted apart', () => {
    const target = freshTarget()
    noteSanitize('row-run', 'abc', 4, false, false, target)
    noteSanitize('row-run', 'abc', 1, false, false, target, true)
    noteMemoMismatch('row-run', target)
    const snap = target.__risuSanitize!.snapshot()
    expect(snap.find((s) => s.source === 'row-run')).toMatchObject({ count: 2, ms: 5, memoHitCount: 1, memoHitMs: 1, memoMismatchCount: 1, supersededCount: 0 })
  })

  it('the memo shadow check is off by default, verifyMemo switches it, and reset leaves it as set', () => {
    const target = freshTarget()
    expect(memoVerifyEnabled()).toBe(false)
    target.__risuSanitize!.verifyMemo(true)
    expect(memoVerifyEnabled()).toBe(true)
    target.__risuSanitize!.reset()
    expect(memoVerifyEnabled()).toBe(true)
    target.__risuSanitize!.verifyMemo(false)
    expect(memoVerifyEnabled()).toBe(false)
  })

  it('snapshot returns copies', () => {
    const target = freshTarget()
    noteSanitize('parse', 'x', 1, false, false, target)
    const snap = target.__risuSanitize!.snapshot()
    snap[0].count = 99
    expect(target.__risuSanitize!.snapshot()[0].count).toBe(1)
  })

  it('never propagates a failure', () => {
    const frozen = Object.freeze({})
    expect(() => noteSanitize('parse', 'x', 1, false, false, frozen)).not.toThrow()
    expect(() => noteSanitize('parse', undefined as unknown as string, 1, false, false, {})).not.toThrow()
  })
})

describe('trimMarkdown measurement', () => {
  const hostile = [
    '<p>ok</p><script>alert(1)</script>',
    '<img src="x" onerror="alert(1)">',
    '<a href="javascript:alert(1)">click</a>',
    '<risu-style>.a{color:red}</risu-style><svg><image href="data:image/svg+xml;base64,AAAA"></image></svg><script>x()</script><p onerror="y()">t</p>',
  ]
  const sources: (SanitizeSource | undefined)[] = [undefined, 'row-run', 'row-pending', 'row-spinner', 'row-empty', 'stream', 'parse', 'other']

  it('returns byte-identical sanitized output for every measureSource and removes the hostile parts', () => {
    for (const payload of hostile) {
      const base = trimMarkdown(payload)
      expect(base).not.toContain('<script')
      expect(base).not.toContain('onerror')
      expect(base).not.toContain('javascript:')
      for (const measureSource of sources) {
        expect(trimMarkdown(payload, { measureSource })).toBe(base)
        expect(trimMarkdown(payload, { measureSource, deferLargeAssetImages: true })).toBe(trimMarkdown(payload, { deferLargeAssetImages: true }))
      }
    }
  })

  it('records each call to __risuSanitize under the given source', () => {
    const handle = (globalThis as Holder).__risuSanitize
    handle?.reset()
    trimMarkdown('<p>a</p>', { measureSource: 'row-run' })
    trimMarkdown('<risu-style>.a{color:red}</risu-style><p>a</p>', { measureSource: 'stream', deferLargeAssetImages: true })
    trimMarkdown('<p>a</p>')
    const snap = (globalThis as Holder).__risuSanitize!.snapshot()
    expect(snap.find((s) => s.source === 'row-run')).toMatchObject({ count: 1, repeatCount: 0 })
    expect(snap.find((s) => s.source === 'stream')).toMatchObject({ count: 1, risuStyleCount: 1, deferredCount: 1 })
    expect(snap.find((s) => s.source === 'other')).toMatchObject({ count: 1, repeatCount: 1 })
  })

  it('a superseded ParseMarkdown run is counted as skipped, not as a sanitize call', async () => {
    const handle = (globalThis as Holder).__risuSanitize
    handle?.reset()
    const result = await ParseMarkdown('<p>a</p>', null, 'back', -1, {}, 'use', { isCurrent: () => false })
    expect(result).toBe('')
    const row = (globalThis as Holder).__risuSanitize!.snapshot().find((s) => s.source === 'parse')
    expect(row).toMatchObject({ count: 0, supersededCount: 1 })
  })

  it('a throwing sanitize still throws with measurement on', () => {
    const throwing = { toString() { throw new Error('boom') } } as unknown as string
    expect(() => trimMarkdown(throwing, { deferLargeAssetImages: true })).toThrow()
    expect(trimMarkdown('<p>x</p>')).toBe('<p>x</p>')
  })
})
