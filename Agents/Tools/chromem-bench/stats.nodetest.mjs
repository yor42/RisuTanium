// Offline tests of stats.mjs. Run: node --test Agents/Tools/chromem-bench/stats.nodetest.mjs
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mulberry32 } from './dataset.mjs'
import { bootstrap, factBootstrap, hashSeed } from './stats.mjs'

const B = 2000

// facts x queriesPerFact items; `delta(factIndex, queryIndex)` is the paired delta of one query.
const make = (facts, perFact, delta, chats = 2) => {
  const items = []
  for (let f = 0; f < facts; f++) for (let q = 0; q < perFact; q++) items.push({ unit: `c${f % chats}|f${f}`, chat: `c${f % chats}`, value: delta(f, q) })
  return items
}
const width = (r) => r.hi - r.lo

describe('fact-level paired bootstrap', () => {
  it('excludes 0 for a clear gain', () => {
    const r = mulberry32(5)
    const items = make(40, 4, () => 0.3 + (r() - 0.5) * 0.2)
    const ci = factBootstrap(items, { resamples: B, seed: 1 })
    assert.ok(ci.lo > 0 && ci.hi > ci.lo, JSON.stringify(ci))
    assert.equal(ci.nUnits, 40)
    assert.equal(ci.n, 160)
  })

  it('includes 0 when the facts move at random around 0', () => {
    const r = mulberry32(11)
    const sign = Array.from({ length: 40 }, () => (r() < 0.5 ? -1 : 1))
    const items = make(40, 4, (f) => sign[f] * 0.5)
    const ci = factBootstrap(items, { resamples: B, seed: 2 })
    assert.ok(ci.lo < 0 && ci.hi > 0, JSON.stringify(ci))
  })

  it('is wider at fact level than at query level when the queries of a fact move together', () => {
    const r = mulberry32(21)
    const sign = Array.from({ length: 30 }, () => (r() < 0.5 ? -1 : 1))
    const items = make(30, 4, (f) => sign[f])
    const byFact = factBootstrap(items, { resamples: B, seed: 3 })
    const byQuery = bootstrap(items, { resamples: B, seed: 3, level: 'query' })
    assert.equal(byFact.mean, byQuery.mean)
    assert.ok(width(byFact) > 1.5 * width(byQuery), `fact ${width(byFact)} vs query ${width(byQuery)}`)
  })

  it('is reproducible for one seed and differs for another', () => {
    const items = make(20, 4, (f, q) => ((f * 7 + q) % 5) / 10 - 0.1)
    const a = factBootstrap(items, { resamples: B, seed: hashSeed('x', 1) })
    const b = factBootstrap(items, { resamples: B, seed: hashSeed('x', 1) })
    const c = factBootstrap(items, { resamples: B, seed: hashSeed('x', 2) })
    assert.deepEqual(a, b)
    assert.notEqual(a.lo, c.lo)
  })

  it('reports per-chat means and how many chats agree in sign', () => {
    const items = [
      { unit: 'a|1', chat: 'a', value: 0.5 }, { unit: 'a|2', chat: 'a', value: 0.5 },
      { unit: 'b|1', chat: 'b', value: 0.25 }, { unit: 'b|2', chat: 'b', value: 0.25 },
      { unit: 'c|1', chat: 'c', value: -0.1 }, { unit: 'c|2', chat: 'c', value: -0.1 },
    ]
    const ci = factBootstrap(items, { resamples: 200, seed: 1 })
    assert.deepEqual(ci.perChat, { a: 0.5, b: 0.25, c: -0.1 })
    assert.equal(ci.signAgree, 2)
    assert.equal(ci.nChats, 3)
  })

  it('collapses to the mean with fewer than two resampling units', () => {
    const ci = factBootstrap([{ unit: 'a', chat: 'a', value: 0.4 }, { unit: 'a', chat: 'a', value: 0.2 }], { resamples: 50, seed: 1 })
    assert.equal(ci.lo, ci.hi)
    assert.ok(Math.abs(ci.mean - 0.3) < 1e-12)
    assert.deepEqual(factBootstrap([], { resamples: 50 }).n, 0)
  })
})
