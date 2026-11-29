// Pure scoring helpers. A ranking is a list of booleans (is this unit relevant), best first.
export const KS = [1, 3, 5, 10]
export const RECALL_KS = [5, 10, 30]

export function precisionAt(flags, k) {
  const top = flags.slice(0, k)
  return top.length ? top.filter(Boolean).length / k : 0
}
export function recallAt(flags, k, totalRelevant) {
  return totalRelevant ? flags.slice(0, k).filter(Boolean).length / totalRelevant : 0
}
export function percentile(sorted, p) {
  if (!sorted.length) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[i]
}
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
export const stderr = (a) => {
  if (a.length < 2) return 0
  const m = mean(a)
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1) / a.length)
}

/** One row per (engine, group): means with n and standard error for the headline metrics. */
export function summarize(rows) {
  const keys = ['p1', 'p3', 'p5', 'p10', 'r5', 'r10', 'r30', 'mrr', 'packRecall', 'packPrecision', 'packTokens', 'packLines', 'relTokenShare', 'rankMs', 'fuseMs', 'packMs', 'lexScored']
  const out = { n: rows.length }
  for (const k of keys) {
    const v = rows.map((r) => r[k]).filter((x) => Number.isFinite(x))
    out[k] = mean(v)
    out[k + 'Se'] = stderr(v)
  }
  const rank = rows.map((r) => r.rankMs + r.fuseMs).sort((a, b) => a - b)
  out.p50Ms = percentile(rank, 50)
  out.p95Ms = percentile(rank, 95)
  return out
}
