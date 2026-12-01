// @vitest-environment node
// N1 budget sweep (#996, row N1 of Agents/Findings-2026-11-29-accurate-ltm-engine.md). OFFLINE and free: it reads SAVED
// `calls.jsonl` score files of earlier judge runs and sends no request (no network, no key, no spend; nothing here imports a
// sender). For each run, engine, budget and query it packs the base order and the judge's `rerank` order with the app's own
// packer (`packOrder` -> `packForRoom`, which re-sorts the block into chat order, so rank decides admission only at the
// budget edge) and reports packed recall, injected tokens and the paired delta with a bootstrap interval.
//
// Inputs (environment, set by the caller; outputs must be outside the repository):
//   SWEEP_RUNS    JSON array of { name, dir, model, width } (dir holds calls.jsonl; width is the candidate count of the run)
//   SWEEP_BUDGETS comma list, default 600,1200,2400
//   SWEEP_OUT     output directory (outside the repository)
//   SWEEP_BOOT    bootstrap resamples, default 5000
//   SWEEP_LIMITS  comma list of simulated wait limits in ms (a call slower than the limit counts as a fallback); 0 = no limit, default 0,800
// Corpus settings are the ones of the saved runs: 3 chats x 2 languages, 600 records, 24 facts (see each run's judge-full.json).
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { makeCorpus } from './dataset.mjs'
import { applyScores } from './judge.mjs'
import { mean } from './metrics.mjs'
import { buildCase, packOrder, rankQuery, relevantUnits, type BenchChat, type EngineName } from './engine'
import { scoreOrder, type QueryScore } from './score'

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const RUNS: Array<{ name: string, dir: string, model: string, width: number }> = JSON.parse(process.env.SWEEP_RUNS ?? '[]')
const BUDGETS = (process.env.SWEEP_BUDGETS ?? '600,1200,2400').split(',').map(Number)
const BOOT = Number(process.env.SWEEP_BOOT ?? 5000)
const LIMITS = (process.env.SWEEP_LIMITS ?? '0,800').split(',').map(Number)
const ENGINES: EngineName[] = ['lexical', 'hybrid']
const CHATS = 3, RECORDS = 600, FACTS = 24

interface Call { chat: number, qid: string, kind: string, lang: string, engine: EngineName, scores: number[] | null, ms: number, width?: number }
interface Pair { lang: string, kind: string, base: QueryScore, judged: QueryScore, fallback: boolean, same: boolean }

function mulberry32(seed: number): () => number {
    let a = seed >>> 0
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Paired percentile bootstrap over queries: resample the per-query deltas with replacement, take the 2.5 / 97.5 percentiles of the resampled mean. */
function bootCi(deltas: number[], seed: number): { mean: number, lo: number, hi: number } {
    const n = deltas.length
    const m = mean(deltas)
    if (n < 2) return { mean: m, lo: m, hi: m }
    const rnd = mulberry32(seed)
    const means: number[] = []
    for (let b = 0; b < BOOT; b++) { let s = 0; for (let i = 0; i < n; i++) s += deltas[Math.floor(rnd() * n)]; means.push(s / n) }
    means.sort((x, y) => x - y)
    return { mean: m, lo: means[Math.floor(0.025 * BOOT)], hi: means[Math.min(BOOT - 1, Math.ceil(0.975 * BOOT) - 1)] }
}

const sha = (p: string) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const f3 = (x: number) => x.toFixed(3)
const sg = (x: number) => (x >= 0 ? '+' : '') + f3(x)
const ci = (c: { mean: number, lo: number, hi: number }) => `${sg(c.mean)} [${sg(c.lo)}, ${sg(c.hi)}]`

function outDir(): string {
    const dir = path.resolve(process.env.SWEEP_OUT ?? path.join(os.tmpdir(), 'chromem-n1-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('SWEEP_OUT must be outside the repository')
    return dir
}

describe('N1 budget sweep (offline, saved scores)', () => {
    test('packs base and judge order at each budget', async () => {
        expect(RUNS.length).toBeGreaterThan(0)
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        const chats = makeCorpus({ chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        const cases = chats.map((c) => buildCase(c))
        const report: Array<Record<string, unknown>> = []
        const lines: string[] = []
        const inputs: Array<Record<string, unknown>> = []
        for (const run of RUNS) {
            const file = path.join(path.resolve(run.dir), 'calls.jsonl')
            if (!fs.existsSync(file)) { lines.push(`## ${run.name}`, '', `MISSING ${file}: cell skipped`, ''); continue }
            const calls: Call[] = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
            // A call refused for account reasons says nothing about the pipeline; none exists in the saved runs used here, but guard it.
            const usable = calls.filter((c) => !/^http (401|402|403|429)/.test((c as unknown as { reason?: string }).reason ?? ''))
            const byKey = new Map(usable.map((c) => [`${c.chat}|${c.qid}|${c.engine}`, c]))
            const widths = new Set(usable.filter((c) => c.scores).map((c) => c.scores!.length))
            inputs.push({ run: run.name, model: run.model, file, bytes: fs.statSync(file).size, sha256: sha(file), calls: calls.length, scored: usable.filter((c) => c.scores).length, widths: [...widths] })
            expect([...widths]).toEqual([run.width])
            for (const limit of LIMITS) {
                for (const budget of BUDGETS) {
                    for (const engine of ENGINES) {
                        const pairs: Pair[] = []
                        for (let ci_ = 0; ci_ < chats.length; ci_++) {
                            const c = cases[ci_]
                            for (const q of chats[ci_].queries) {
                                const call = byKey.get(`${ci_}|${q.id}|${engine}`)
                                if (!call) continue
                                const rel = relevantUnits(c, q)
                                const order = rankQuery(c, q.text, engine).order
                                const bp = await packOrder(c, order, budget)
                                const base = scoreOrder(order, rel, bp)
                                const scores = call.scores && (limit === 0 || call.ms <= limit) ? call.scores : null
                                const applied = applyScores(order, scores, 'rerank', 0, Infinity)
                                const jp = await packOrder(c, applied.inject, budget)
                                const judged = scoreOrder(applied.order, rel, jp)
                                // The block is in chat order, so "same block" is set equality of the admitted units.
                                const admitted = new Set(bp.picks)
                                const same = admitted.size === jp.picks.length && jp.picks.every((u) => admitted.has(u))
                                pairs.push({ lang: chats[ci_].lang, kind: q.kind, base, judged, fallback: scores === null, same })
                            }
                        }
                        const groups: Record<string, Pair[]> = {}
                        for (const p of pairs) for (const g of [`lang:${p.lang}`, `${p.lang}/${p.kind}`, 'all']) (groups[g] ??= []).push(p)
                        for (const [g, ps] of Object.entries(groups)) {
                            const seed = 996 + budget + (g.length * 7) + (engine === 'hybrid' ? 1 : 0)
                            const dRec = bootCi(ps.map((p) => p.judged.packRecall - p.base.packRecall), seed)
                            const dTok = bootCi(ps.map((p) => p.judged.packTokens - p.base.packTokens), seed + 1)
                            const dP1 = bootCi(ps.map((p) => p.judged.p1 - p.base.p1), seed + 2)
                            const dP5 = bootCi(ps.map((p) => p.judged.p5 - p.base.p5), seed + 3)
                            report.push({
                                run: run.name, model: run.model, width: run.width, limitMs: limit, budget, engine, group: g, n: ps.length,
                                fallbackShare: mean(ps.map((p) => (p.fallback ? 1 : 0))), packChangedShare: mean(ps.map((p) => (p.same ? 0 : 1))),
                                baseRecall: mean(ps.map((p) => p.base.packRecall)), judgedRecall: mean(ps.map((p) => p.judged.packRecall)), dRecall: dRec,
                                baseTokens: mean(ps.map((p) => p.base.packTokens)), judgedTokens: mean(ps.map((p) => p.judged.packTokens)), dTokens: dTok,
                                baseLines: mean(ps.map((p) => p.base.packLines)), judgedLines: mean(ps.map((p) => p.judged.packLines)),
                                baseP1: mean(ps.map((p) => p.base.p1)), dP1, baseP5: mean(ps.map((p) => p.base.p5)), dP5,
                                // Queries whose base pack is already complete cannot gain; the share says how much headroom the budget leaves.
                                baseFullShare: mean(ps.map((p) => (p.base.packRecall >= 1 ? 1 : 0))),
                            })
                        }
                    }
                }
            }
        }
        fs.writeFileSync(path.join(dir, 'n1-sweep.json'), JSON.stringify({ generatedAt: new Date().toISOString(), method: `paired percentile bootstrap over queries, ${BOOT} resamples, seeded; rerank variant; budgets ${BUDGETS.join(',')}; limits ${LIMITS.join(',')}`, inputs, report }, null, 2))
        const head = ['| run | engine | budget | group | n | base recall | judge recall | d recall [95% CI] | base tok | judge tok | d tok [95% CI] | pack changed | base full | fallback |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
        for (const limit of LIMITS) {
            lines.push(`## simulated wait limit: ${limit === 0 ? 'none' : `${limit} ms`}`, '', ...head)
            for (const r of report.filter((x) => x.limitMs === limit && x.group !== 'all') as Array<Record<string, any>>) {
                lines.push(`| ${r.run} | ${r.engine} | ${r.budget} | ${r.group} | ${r.n} | ${f3(r.baseRecall)} | ${f3(r.judgedRecall)} | ${ci(r.dRecall)} | ${r.baseTokens.toFixed(0)} | ${r.judgedTokens.toFixed(0)} | ${ci(r.dTokens)} | ${f3(r.packChangedShare)} | ${f3(r.baseFullShare)} | ${f3(r.fallbackShare)} |`)
            }
            lines.push('')
        }
        fs.writeFileSync(path.join(dir, 'n1-sweep.md'), lines.join('\n') + '\n')
        expect(report.length).toBeGreaterThan(0)
    }, 3 * 3600_000)
})
