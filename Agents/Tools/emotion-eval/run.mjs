// Emotion-classifier evaluation harness (issue #976). Offline by default: it talks only to the endpoint URLs you
// give it (a local server, or a hosted one you chose). See README.md.
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { makeDataset, LABEL_SETS } from './dataset.mjs'
import { assertAllowedUrl, c1, c2, constrained, assertDecisionUrl, decision, decisionPlan, DECISION_KEY_ENV, DECISION_MODELS, summarize } from './lib.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function parseArgs(argv) {
  const a = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`)
    const k = argv[i].slice(2)
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'
    a[k] = v
  }
  return a
}

/** Report-safe URL: no userinfo, query or fragment. */
function bare(u) { if (!u) return u; try { const x = new URL(u); return `${x.origin}${x.pathname}` } catch { return '(invalid)' } }

export function hardware() {
  let gpu = ''
  try { gpu = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader'], { encoding: 'utf8', timeout: 5000 }).trim() } catch { /* no NVIDIA GPU */ }
  const cpus = os.cpus()
  return { platform: `${os.platform()} ${os.release()}`, cpu: cpus[0]?.model, logicalCores: cpus.length, ramGiB: +(os.totalmem() / 2 ** 30).toFixed(1), gpu, node: process.version, note: 'Best-case PC hardware: a lower bound for latency, not a phone number.' }
}

/** Runs the selected methods; exported so the self-test drives the same code the CLI does. */
export async function evaluate(opts) {
  const cfg = {
    baseUrl: opts.baseUrl, model: opts.model, keyEnv: opts.keyEnv, timeoutMs: opts.timeoutMs ?? 60000,
    temperature: opts.temperature, constrainedMode: opts.constrainedMode ?? 'schema', constrainedMaxTokens: opts.constrainedMaxTokens,
    embedUrl: opts.embedUrl, embedModel: opts.embedModel, embedKeyEnv: opts.embedKeyEnv, embedQueryPrefix: opts.embedQueryPrefix, embedDocPrefix: opts.embedDocPrefix,
    decisionUrl: opts.decisionUrl,
  }
  for (const u of [cfg.baseUrl, cfg.embedUrl]) if (u) assertAllowedUrl(u)
  const sets = opts.sets ?? Object.keys(LABEL_SETS)
  const items = makeDataset(opts.seed ?? 1337).filter((i) => sets.includes(i.set) && (!opts.langs || opts.langs.includes(i.lang)))
  const lastN = opts.lastN ?? [2]
  const methods = []
  if (opts.methods.includes('c2')) methods.push({ name: 'C2-submodel', needs: 'baseUrl', run: (it, labels) => c2(cfg, it, labels) })
  if (opts.methods.includes('c1')) {
    const state = { history: opts.history ? new Map() : null }
    methods.push({ name: 'C1-embedding', needs: 'embedUrl', run: (it, labels) => c1(cfg, it, labels, state) })
  }
  if (opts.methods.includes('constrained')) for (const n of lastN) methods.push({ name: `constrained-last${n}`, needs: 'baseUrl', run: (it, labels) => constrained(cfg, it, labels, n) })
  const decisionModels = opts.decisionModels ?? DECISION_MODELS
  const maxRequests = opts.maxRequests ?? 400
  if (!Number.isInteger(maxRequests) || maxRequests < 0) throw new Error('--max-requests must be a non-negative integer')
  if (opts.decisionUrl) assertDecisionUrl(opts.decisionUrl)
  let spent = 0
  if (opts.methods.includes('decision')) for (const model of decisionModels) for (const n of lastN) methods.push({ name: `decision[${model}]-last${n}`, needs: 'decisionKey', run: (it, labels) => { if (++spent > maxRequests) throw new Error(`--max-requests ${maxRequests} reached`); return decision(cfg, it, labels, n, model) } })

  const report = { generatedAt: new Date().toISOString(), hardware: hardware(), seed: opts.seed ?? 1337, price: opts.price ?? null, config: { ...cfg, keyEnv: cfg.keyEnv ? '(env var name only)' : '', embedKeyEnv: cfg.embedKeyEnv ? '(env var name only)' : '', baseUrl: bare(cfg.baseUrl), embedUrl: bare(cfg.embedUrl), decisionUrl: bare(cfg.decisionUrl) }, results: {}, skipped: {} }
  for (const m of methods) {
    if (m.needs === 'baseUrl' && !cfg.baseUrl) { report.skipped[m.name] = 'no --base-url'; continue }
    if (m.needs === 'embedUrl' && !cfg.embedUrl) { report.skipped[m.name] = 'no --embed-url'; continue }
    if (m.needs === 'decisionKey') {
      const plan = decisionPlan({ items: items.length, models: decisionModels, lastN, labelSets: sets.map((s) => LABEL_SETS[s]) })
      report.decisionPlan = { ...plan, maxRequests }
      if (!opts.spendOk) { report.skipped[m.name] = `dry run: ${plan.requests} requests, est. <= $${plan.estUsdUpperBound} (cap ${maxRequests}); add --spend-ok to run`; continue }
      if (plan.requests > maxRequests) { report.skipped[m.name] = `plan needs ${plan.requests} requests, over --max-requests ${maxRequests}`; continue }
      if (!process.env[DECISION_KEY_ENV]) throw new Error(`${DECISION_KEY_ENV} is not set; refusing to run the decision leg`)
    }
    for (const setName of sets) {
      const labels = LABEL_SETS[setName]
      const rows = []
      const subset = items.filter((i) => i.set === setName)
      for (const it of opts.limit ? subset.slice(0, opts.limit) : subset) {
        const withStream = { ...it, stream: `${setName}|${it.lang}` }
        rows.push({ item: withStream, res: await m.run(withStream, labels) })
      }
      if (!rows.length) continue
      report.results[`${m.name} | ${setName}`] = { ...summarize(rows, opts.price), sampleErrors: [...new Set(rows.map((r) => r.res.error).filter(Boolean))].slice(0, 3), unsupported: rows.filter((r) => r.res.unsupported).length, items: rows.map((r) => ({ id: r.item.id, gold: r.item.gold, pred: r.res.pred })) }
    }
  }
  return report
}

export function markdown(report) {
  const lines = ['| method | label set | n | acc | clean | shift | p50 ms | p95 ms | in tok | out tok | $/turn | errors |', '|---|---|---|---|---|---|---|---|---|---|---|---|']
  for (const [k, r] of Object.entries(report.results)) {
    const [m, s] = k.split(' | ')
    lines.push(`| ${m} | ${s} | ${r.n} | ${r.accuracy} | ${r.byKind.clean ?? '-'} | ${r.byKind.shift ?? '-'} | ${r.p50ms} | ${r.p95ms} | ${r.meanInTok}${r.tokensEstimated ? '*' : ''} | ${r.meanOutTok} | ${r.usdPerTurn ?? '-'} | ${r.errors} |`)
  }
  for (const [k, why] of Object.entries(report.skipped)) lines.push(`| ${k} | - | - | skipped: ${why} |`)
  return lines.join('\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = parseArgs(process.argv.slice(2))
  const out = path.resolve(a.out ?? path.join(os.tmpdir(), 'emotion-eval-out'))
  const lo = out.toLowerCase(), lr = repoRoot.toLowerCase()
  if (lo === lr || lo.startsWith(lr + path.sep) || lo.includes(`${path.sep}.claude${path.sep}worktrees${path.sep}`)) throw new Error('--out must be outside the repository')
  const report = await evaluate({
    baseUrl: a['base-url'], model: a.model, keyEnv: a['key-env'] ?? 'EMO_API_KEY',
    embedUrl: a['embed-url'], embedModel: a['embed-model'], embedKeyEnv: a['embed-key-env'], embedQueryPrefix: a['embed-query-prefix'], embedDocPrefix: a['embed-doc-prefix'],
    decisionUrl: a['decision-url'], decisionModels: a['decision-models']?.split(','), maxRequests: a['max-requests'] ? Number(a['max-requests']) : undefined, spendOk: a['spend-ok'] === 'true',
    methods: (a.methods ?? 'c2,c1,constrained').split(','), sets: a.sets?.split(','), langs: a.langs?.split(','), limit: a.limit ? Number(a.limit) : undefined,
    lastN: a['last-n']?.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0), constrainedMode: a['constrained-mode'], temperature: a.temperature != null ? Number(a.temperature) : undefined,
    history: a.history === 'true', price: a['price-in'] ? { in: Number(a['price-in']), out: Number(a['price-out'] ?? 0) } : null,
  })
  fs.mkdirSync(out, { recursive: true })
  const file = path.join(out, `emotion-eval-${Date.now()}.json`)
  fs.writeFileSync(file, JSON.stringify(report, null, 2))
  console.log(markdown(report))
  console.log(`\nhardware: ${JSON.stringify(report.hardware)}\nwrote ${file}`)
}
