/**
 * The bounded store behind the sanitize memo, with small limits. Pure data-structure rows: no DOM.
 *
 * Labels: G = guard for a new invariant (the module is new, so it is not a reproducer).
 */
import { describe, expect, it } from 'vitest'
import { createSanitizeMemo } from '../sanitizeMemo'

function make(capacity = 3, charBudget = 100, entryCharLimit = 40) {
  return createSanitizeMemo({ capacity, charBudget, entryCharLimit }).memo
}

// Every key below is 'kN' (2 chars) with an output of the stated length, so an entry weighs 2 + output length.
const out = (n: number) => 'o'.repeat(n)

describe('sanitize memo store', () => {
  it('G: a stored output is returned only for its own (defer, hideAll) pair', () => {
    const memo = make()
    memo.store('k1', false, false, out(3))
    expect(memo.lookup('k1', false, false)).toBe(out(3))
    expect(memo.lookup('k1', true, false)).toBeUndefined()
    expect(memo.lookup('k1', false, true)).toBeUndefined()
    expect(memo.lookup('k2', false, false)).toBeUndefined()
  })

  it('G: a slot hits only for the theme variant it was stored with, and a store overwrites it', () => {
    const memo = make()
    memo.store('k1', false, true, out(3), 'a')
    expect(memo.lookup('k1', false, true, 'b')).toBeUndefined()
    expect(memo.lookup('k1', false, true)).toBeUndefined()
    expect(memo.lookup('k1', false, true, 'a')).toBe(out(3))
    memo.store('k1', false, true, out(4), 'b')
    expect(memo.lookup('k1', false, true, 'a')).toBeUndefined()
    expect(memo.lookup('k1', false, true, 'b')).toBe(out(4))
    expect(memo.stats().chars).toBe(2 + 4 + 1)
  })

  it('G: at most `capacity` entries, the oldest is evicted first', () => {
    const memo = make()
    for (const key of ['k1', 'k2', 'k3', 'k4']) {
      memo.store(key, false, false, out(3))
    }
    expect(memo.stats().entries).toBe(3)
    expect(memo.lookup('k1', false, false)).toBeUndefined()
    expect(memo.lookup('k4', false, false)).toBe(out(3))
  })

  it('G: the char budget bounds the total and evicts the oldest', () => {
    const memo = make(10, 100, 40)
    for (const key of ['k1', 'k2', 'k3']) {
      memo.store(key, false, false, out(38))
    }
    expect(memo.stats().chars).toBe(80)
    expect(memo.stats().entries).toBe(2)
    expect(memo.lookup('k1', false, false)).toBeUndefined()
    expect(memo.stats().chars).toBeLessThanOrEqual(100)
  })

  it('G: a new entry over the per-entry limit is never stored', () => {
    const memo = make()
    memo.store('k1', false, false, out(39))
    expect(memo.stats()).toMatchObject({ entries: 0, chars: 0, stores: 0 })
    expect(memo.lookup('k1', false, false)).toBeUndefined()
  })

  it('G: least recently used first, a hit refreshes and a partial miss does not', () => {
    const memo = make()
    memo.store('k1', false, false, out(3))
    memo.store('k2', false, false, out(3))
    memo.store('k3', false, false, out(3))
    expect(memo.lookup('k1', false, false)).toBe(out(3))
    memo.store('k4', false, false, out(3))
    expect(memo.lookup('k2', false, false)).toBeUndefined()
    expect(memo.lookup('k1', false, false)).toBe(out(3))
    // a partial miss on k3 (entry present, pair absent) leaves its recency alone
    memo.lookup('k3', true, true)
    memo.store('k5', false, false, out(3))
    expect(memo.lookup('k3', false, false)).toBeUndefined()
  })

  it('G: the char total is exact after insert, replace, eviction and clear', () => {
    const memo = make()
    memo.store('k1', false, false, out(10))
    expect(memo.stats().chars).toBe(12)
    memo.store('k1', false, false, out(4))
    expect(memo.stats().chars).toBe(6)
    memo.store('k2', false, false, out(8))
    expect(memo.stats().chars).toBe(16)
    memo.store('k3', false, false, out(1))
    memo.store('k4', false, false, out(1))
    expect(memo.stats().entries).toBe(3)
    expect(memo.stats().chars).toBe(10 + 3 + 3)
    memo.clear()
    expect(memo.stats()).toMatchObject({ entries: 0, chars: 0 })
  })

  it('G (a): a second pair within the limit is added, the total rises by its length and the entry becomes newest', () => {
    const memo = make()
    memo.store('k1', false, false, out(5))
    memo.store('k2', false, false, out(5))
    memo.store('k3', false, false, out(5))
    const before = memo.stats().chars
    memo.store('k1', true, false, out(6))
    expect(memo.stats().chars).toBe(before + 6)
    // no lookup of k1 before the eviction: only the add itself may have made it newest
    memo.store('k4', false, false, out(5))
    expect(memo.stats().entries).toBe(3)
    expect(memo.lookup('k2', false, false)).toBeUndefined()
    expect(memo.lookup('k1', true, false)).toBe(out(6))
    expect(memo.lookup('k1', false, false)).toBe(out(5))
  })

  it('G (b): a second pair that would push the entry over the limit changes nothing', () => {
    const memo = make()
    memo.store('k1', false, false, out(30))
    memo.store('k2', false, false, out(5))
    const before = memo.stats()
    memo.store('k1', true, false, out(10))
    expect(memo.stats().chars).toBe(before.chars)
    expect(memo.stats().stores).toBe(before.stores)
    // recency is unchanged by the refused add: k1 is still the oldest entry, so the next insert past capacity evicts it
    memo.store('k3', false, false, out(5))
    memo.store('k4', false, false, out(5))
    expect(memo.lookup('k1', false, false)).toBeUndefined()
    expect(memo.lookup('k2', false, false)).toBe(out(5))
  })

  it('G (c): an add that pushes the total over budget evicts the oldest other entry, never the written one', () => {
    const memo = make(10, 100, 70)
    memo.store('k1', false, false, out(38))
    memo.store('k2', false, false, out(38))
    memo.store('k2', true, false, out(22))
    expect(memo.lookup('k1', false, false)).toBeUndefined()
    expect(memo.lookup('k2', false, false)).toBe(out(38))
    expect(memo.lookup('k2', true, false)).toBe(out(22))
    expect(memo.stats().chars).toBe(2 + 38 + 22)
  })

  it('G: replacing a stored output adjusts the entry size and honours the entry limit', () => {
    const memo = make()
    memo.store('k1', false, false, out(10))
    memo.store('k1', false, false, out(20))
    expect(memo.stats().chars).toBe(22)
    memo.store('k1', false, false, out(39))
    expect(memo.lookup('k1', false, false)).toBe(out(20))
    expect(memo.stats().chars).toBe(22)
  })
})
