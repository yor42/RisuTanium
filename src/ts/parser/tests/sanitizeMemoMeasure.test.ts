// @vitest-environment jsdom
/**
 * The memo's measurement counters. MEASURE is true under vitest (`import.meta.env.DEV`); the first test asserts it, so a
 * run where it is false fails loudly instead of passing vacuously.
 *
 * Labels: G = guard for new fields and a new MEASURE-only feature (the fields do not exist on the base).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { ParseMarkdown, trimMarkdown } from '../parser.svelte'
import { clearSanitizeMemo, sanitizeMemoStatsForTests, sanitizeMemoStore } from '../sanitizeMemo'
import { type SanitizeHandle, type SanitizeSource } from '../sanitizeMeasure'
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
        characters: [{ chatPage: 0, chats: [{}], defaultVariables: '' }],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../stores.svelte')
})

//#endregion

type Holder = { __risuSanitize?: SanitizeHandle }
const handle = () => (globalThis as Holder).__risuSanitize!
const row = (source: SanitizeSource) => handle().snapshot().find((s) => s.source === source)

beforeEach(() => {
  clearSanitizeMemo()
  // The handle is installed by the first noted call, so note one before switching anything on.
  trimMarkdown('<p>warm-up</p>')
  handle().reset()
})

afterEach(() => {
  handle().verifyMemo(false)
})

it('runs under vitest (MEASURE is true)', () => {
  expect(MEASURE).toBe(true)
})

describe('memo counters', () => {
  it('G T12 (i): a skipped superseded run alone leaves a visible parse row', async () => {
    expect(await ParseMarkdown('<p>t12i</p>', null, 'back', -1, {}, 'use', { isCurrent: () => false })).toBe('')
    expect(row('parse')).toMatchObject({ count: 0, supersededCount: 1 })
  })

  it('G T12 (ii): a miss then a hit are two calls, one of them a memo hit', () => {
    const x = '<p>t12ii</p>'
    trimMarkdown(x, { memo: true, measureSource: 'other' })
    trimMarkdown(x, { memo: true, measureSource: 'other' })
    const other = row('other')!
    expect(other).toMatchObject({ count: 2, memoHitCount: 1, supersededCount: 0, memoMismatchCount: 0 })
    expect(other.memoHitMs).toBeGreaterThanOrEqual(0)
    expect(other.memoHitMs).toBeLessThanOrEqual(other.ms)
  })

  it('G T12b (i): the shadow check counts no extra call, stores nothing and reports no mismatch for a faithful hit', () => {
    const x = '<p>t12bi</p>'
    const reference = trimMarkdown(x, { memo: false })
    trimMarkdown(x, { memo: true, measureSource: 'row-run' })
    handle().verifyMemo(true)
    const before = row('row-run')!.count
    const stores = sanitizeMemoStatsForTests().stores
    const hit = trimMarkdown(x, { memo: true, measureSource: 'row-run' })
    expect(hit).toBe(reference)
    expect(row('row-run')).toMatchObject({ count: before + 1, memoHitCount: 1, memoMismatchCount: 0 })
    expect(sanitizeMemoStatsForTests().stores).toBe(stores)
  })

  it('G T12b (ii): a poisoned stored output is returned and reported as one mismatch', () => {
    const x = '<p>t12bii</p>'
    trimMarkdown(x, { memo: true, measureSource: 'row-run' })
    sanitizeMemoStore(x, false, false, 'poison')
    handle().verifyMemo(true)
    const before = row('row-run')!.count
    const stores = sanitizeMemoStatsForTests().stores
    expect(trimMarkdown(x, { memo: true, measureSource: 'row-run' })).toBe('poison')
    expect(row('row-run')).toMatchObject({ count: before + 1, memoHitCount: 1, memoMismatchCount: 1 })
    expect(sanitizeMemoStatsForTests().stores).toBe(stores)
  })

  it('G: with the shadow check off a poisoned hit is not compared', () => {
    const x = '<p>t12off</p>'
    trimMarkdown(x, { memo: true, measureSource: 'row-run' })
    sanitizeMemoStore(x, false, false, 'poison')
    expect(trimMarkdown(x, { memo: true, measureSource: 'row-run' })).toBe('poison')
    expect(row('row-run')!.memoMismatchCount).toBe(0)
  })
})
