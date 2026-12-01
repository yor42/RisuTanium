// Paired percentile bootstrap for the #996 N2/N3 tables (plan section 6). The unit of resampling is the FACT: the four query
// kinds of one fact share records and the answer, so they move together; a resample draws whole facts with replacement and the
// statistic is the mean over the queries of the drawn facts. Negatives (no fact) are resampled per chat: callers give them the
// unit `neg:<chat>`. `level: 'query'` resamples single queries instead; it exists only so a test can show how much narrower an
// interval looks when the clustering is ignored.
// Items are { unit, chat, value }: `value` is the per-query paired delta (or a plain rate value for a one-sample interval).
import { mulberry32 } from './dataset.mjs'

export const RESAMPLES = 5000
const LEVELS = ['unit', 'query']

export function hashSeed(...parts) {
  let h = 2166136261
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return h >>> 0
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** Per-chat means of the items and how many chats have the sign of `overall` (a zero mean agrees with nothing). */
export function perChat(items, overall) {
  const by = new Map()
  for (const it of items) {
    const a = by.get(it.chat) ?? []
    a.push(it.value)
    by.set(it.chat, a)
  }
  const means = {}
  let agree = 0
  for (const [chat, vs] of [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    means[chat] = mean(vs)
    if (overall !== 0 && Math.sign(means[chat]) === Math.sign(overall)) agree++
  }
  return { means, agree, chats: by.size }
}

/**
 * Mean of `items` with a 95% percentile interval from `resamples` seeded resamples. Returns
 * { mean, lo, hi, n, nUnits, nChats, perChat, signAgree }. With fewer than two resampling units the interval collapses to the mean.
 */
export function bootstrap(items, { resamples = RESAMPLES, seed = 1, level = 'unit' } = {}) {
  if (!LEVELS.includes(level)) throw new Error(`bad level ${level}`)
  const n = items.length
  const m = mean(items.map((i) => i.value))
  const pc = perChat(items, m)
  const base = { mean: m, lo: m, hi: m, n, nUnits: 0, nChats: pc.chats, perChat: pc.means, signAgree: pc.agree }
  if (!n) return base
  const groups = new Map()
  items.forEach((it, i) => {
    const k = level === 'unit' ? it.unit : i
    const g = groups.get(k) ?? { sum: 0, count: 0 }
    g.sum += it.value
    g.count++
    groups.set(k, g)
  })
  const sums = [...groups.values()].map((g) => g.sum)
  const counts = [...groups.values()].map((g) => g.count)
  const u = sums.length
  base.nUnits = u
  if (u < 2) return base
  const rnd = mulberry32(seed)
  const means = new Float64Array(resamples)
  for (let b = 0; b < resamples; b++) {
    let s = 0
    let c = 0
    for (let i = 0; i < u; i++) {
      const j = Math.floor(rnd() * u)
      s += sums[j]
      c += counts[j]
    }
    means[b] = s / c
  }
  means.sort()
  return { ...base, lo: means[Math.floor(0.025 * resamples)], hi: means[Math.min(resamples - 1, Math.ceil(0.975 * resamples) - 1)] }
}

/** Fact-level paired interval: the unit is the fact (a query of kind negative carries the unit `neg:<chat>`). */
export const factBootstrap = (items, opts = {}) => bootstrap(items, { ...opts, level: 'unit' })
