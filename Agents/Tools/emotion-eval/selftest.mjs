// Plain-node acceptance test of the harness plumbing against the offline mock (not collected by `pnpm test`).
//   node Agents/Tools/emotion-eval/selftest.mjs
import assert from 'node:assert/strict'
import { startMock } from './mock-server.mjs'
import { evaluate, markdown } from './run.mjs'
import { makeDataset } from './dataset.mjs'
import { c2Parse, lastSentences, percentile, assertAllowedUrl, assertDecisionUrl, decisionPlan } from './lib.mjs'

const d = makeDataset()
assert.equal(d.length, 190)
assert.deepEqual(d, makeDataset(), 'dataset is deterministic')
assert.ok(new Set(d.map((i) => i.lang)).size >= 7)

assert.equal(c2Parse('Happy\n', ['sad', 'happy']), 'happy')
assert.equal(c2Parse('very sadness', ['sad', 'happy']), 'sad', 'substring fallback, label-list order')
assert.equal(c2Parse('???', ['neutral', 'sad']), 'neutral')
assert.equal(c2Parse('???', ['happy', 'sad']), null)
assert.equal(lastSentences('One. Two. Three.', 2), 'Two. Three.')
assert.equal(lastSentences('彼女は笑った。彼女は泣いた。', 1), '彼女は泣いた。')
assert.equal(percentile([1, 2, 3, 4], 50), 2)
assert.equal(percentile([1, 2, 3, 4], 95), 4)
assert.throws(() => assertAllowedUrl('https://realm.risuai.xyz/x'))

const mock = await startMock()
try {
  const rep = await evaluate({ baseUrl: mock.url, model: 'mock', embedUrl: mock.url, embedModel: 'mock', methods: ['c2', 'c1', 'constrained', 'decision'], lastN: [1, 2], price: { in: 0.1, out: 0.4 } })
  const r = rep.results
  assert.equal(r['C2-submodel | basic7'].n, 98)
  assert.equal(r['constrained-last2 | basic7'].accuracy, 1, 'two sentences always contain the whole cue, and the mock reads the last cue')
  assert.equal(r['constrained-last2 | basic7'].byKind.shift, 1)
  assert.ok(r['constrained-last1 | basic7'].accuracy < 1, 'one sentence can cut a two-sentence cue in half')
  assert.ok(r['C2-submodel | basic7'].byKind.shift < 0.2, 'whole-reply read is diluted by the earlier cue on the mock')
  assert.equal(r['C1-embedding | custom6'].n, 36)
  assert.ok(r['C2-submodel | basic7'].usdPerTurn > 0)
  assert.ok(r['C2-submodel | basic7'].p95ms >= r['C2-submodel | basic7'].p50ms)
  const dryKey = Object.keys(rep.skipped).find((k) => k.startsWith('decision['))
  assert.ok(dryKey && /dry run/.test(rep.skipped[dryKey]), 'decision leg is a dry run unless --spend-ok')
  assert.ok(rep.decisionPlan.requests === 190 * 2 * 2)
  assert.ok(rep.decisionPlan.estUsdUpperBound < 0.5)
  const base = { baseUrl: mock.url, model: 'mock', methods: ['decision'], sets: ['basic7'], lastN: [2], decisionUrl: `${mock.url.replace(/\/v1$/, '')}/decisions`, decisionModels: ['mock/decision'] }
  assert.doesNotThrow(() => assertDecisionUrl('https://openrouter.ai/api/alpha/decisions'))
  for (const bad of ['http://openrouter.ai/x', 'https://example.com/x', 'http://example.com/x', 'https://openrouter.ai.evil.test/x']) assert.throws(() => assertDecisionUrl(bad), /refusing/, bad)
  for (const bad of [NaN, -1, 1.5]) await assert.rejects(() => evaluate({ ...base, spendOk: true, maxRequests: bad }), /non-negative integer/)
  await assert.rejects(() => evaluate({ ...base, decisionUrl: 'http://example.com/x' }), /refusing/)
  delete process.env.OPENROUTER_API_KEY
  await assert.rejects(() => evaluate({ ...base, spendOk: true }), /OPENROUTER_API_KEY is not set/)
  process.env.OPENROUTER_API_KEY = 'test-key-not-real'
  const live = await evaluate({ ...base, spendOk: true })
  const dr = live.results['decision[mock/decision]-last2 | basic7']
  assert.equal(dr.items.length, 98); assert.deepEqual(Object.keys(dr.items[0]), ['id', 'gold', 'pred'], 'per-item rows hold ids and labels only, no text')
  assert.equal(dr.n, 98); assert.equal(dr.accuracy, 1); assert.ok(dr.reportedUsdPerTurn > 0)
  assert.ok(!JSON.stringify(live).includes('test-key-not-real'), 'key never reaches the report')
  const echoed = await evaluate({ ...base, spendOk: true, decisionModels: ['echo/401'], limit: 2 })
  assert.ok(!JSON.stringify(echoed).includes('test-key-not-real'), 'an echoed credential is scrubbed from the report')
  assert.ok(JSON.stringify(echoed).includes('[key]'))
  const capped = await evaluate({ ...base, spendOk: true, maxRequests: 10 })
  assert.match(Object.values(capped.skipped)[0], /over --max-requests 10/)
  delete process.env.OPENROUTER_API_KEY
  assert.ok(!JSON.stringify(rep).includes('Bearer'))
  console.log(markdown(rep))
} finally { await mock.close() }
console.log('\nselftest ok')
