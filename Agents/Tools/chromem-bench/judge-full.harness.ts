// @vitest-environment node
// ChroMemory judge, full run (#993 follow-up to #986). Do not run it directly: use `judge-full-run.mjs`, which owns the flags
// and the spend guard. Every query of the corpus (both languages, all chats) goes through the judge once per engine
// (lexical and hybrid): 6 chats x 72 queries x 2 engines = 864 requests per model at the default corpus. The raw scores of
// every call are written to `calls.jsonl` (no passage text), so thresholds and the latency limit are analysed afterwards
// WITHOUT further requests: `--replay <dir>` recomputes the report from a saved `calls.jsonl` offline and free.
//
// What this adds over judge.harness.ts: all queries, not 9; per-call latency kept raw so a limit (the 800 ms the app would
// use) is simulated afterwards from an uncensored run (the call is given a long timeout; a call over the simulated limit
// counts as a fallback); a filter threshold sweep; per-language and per-kind rows; 95% intervals over queries; a hard
// dollar cap (`--max-usd`) next to the request cap.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { makeCorpus } from './dataset.mjs'
import { CANDIDATES, DECISION_URL, KEY_ENV, SpendGuard, applyScores, judge } from './judge.mjs'
import { startMock } from './judge-mock.mjs'
import { mean, percentile } from './metrics.mjs'
import { buildCase, packOrder, rankQuery, relevantUnits, type BenchChat, type EngineName } from './engine'
import { scoreOrder, type QueryScore } from './score'

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const num = (k: string, d: number): number => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d }
const CHATS = num('CHROMEM_CHATS', 3)
const RECORDS = num('CHROMEM_RECORDS', 600)
const FACTS = num('CHROMEM_FACTS', 24)
const BUDGET = num('CHROMEM_BUDGET', 2400)
const TIMEOUT_MS = num('JUDGE_TIMEOUT_MS', 2000)
const LIMITS_MS = (process.env.JUDGE_LIMITS_MS ?? '800').split(',').map(Number).filter((x) => x > 0)
const THRESHOLDS = (process.env.JUDGE_THRESHOLDS ?? '1,1.5,2').split(',').map(Number).filter((x) => x >= 0)
const MAX_USD = num('JUDGE_MAX_USD', 0.5)
const LIMIT_QUERIES = num('JUDGE_QUERIES_PER_CHAT', 0) // 0 = every query
const LIVE = process.env.JUDGE_FULL_LIVE === '1'
const REPLAY = process.env.JUDGE_REPLAY ?? ''
const ENGINES: EngineName[] = ['lexical', 'hybrid']

function outDir(): string {
    const dir = path.resolve(process.env.JUDGE_OUT ?? path.join(os.tmpdir(), 'chromem-judge-full-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('JUDGE_OUT must be outside the repository')
    return dir
}

interface Call { chat: number, qid: string, kind: string, lang: string, engine: EngineName, scores: number[] | null, reason: string, ms: number, cost: number | null, inTok: number | null, outTok: number | null }
interface Row { base: QueryScore, judged: QueryScore, ok: boolean }

const ci = (xs: number[]): { mean: number, lo: number, hi: number } => {
    const n = xs.length
    const m = mean(xs)
    if (n < 2) return { mean: m, lo: m, hi: m }
    const se = Math.sqrt(xs.reduce((t, x) => t + (x - m) ** 2, 0) / (n - 1) / n)
    return { mean: m, lo: m - 1.96 * se, hi: m + 1.96 * se }
}

function summarize(rows: Row[]) {
    const del = (f: (s: QueryScore) => number) => ci(rows.map((r) => f(r.judged) - f(r.base)))
    const baseTok = mean(rows.map((r) => r.base.packTokens))
    return {
        n: rows.length,
        used: rows.filter((r) => r.ok).length / Math.max(1, rows.length),
        dP1: del((s) => s.p1), dP5: del((s) => s.p5), dR10: del((s) => s.r10), dPackRecall: del((s) => s.packRecall),
        tokensBase: baseTok,
        tokensChange: baseTok ? mean(rows.map((r) => r.judged.packTokens)) / baseTok - 1 : 0,
    }
}

describe('chromem judge, full run', () => {
    test('runs every query (or replays saved calls) and reports', async () => {
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        const chats = makeCorpus({ chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        const cases = chats.map((c) => buildCase(c))
        const queriesOf = (c: BenchChat) => (LIMIT_QUERIES ? c.queries.slice(0, LIMIT_QUERIES) : c.queries)

        let calls: Call[] = []
        const meta: Record<string, unknown> = {}
        if (REPLAY) {
            calls = fs.readFileSync(path.join(path.resolve(REPLAY), 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
            meta.replayOf = path.resolve(REPLAY)
        } else {
            const guard = new SpendGuard({ spendOk: process.env.JUDGE_SPEND_OK === '1', maxRequests: Number(process.env.JUDGE_MAX_REQUESTS) })
            let url = process.env.JUDGE_URL ?? DECISION_URL
            let mock: Awaited<ReturnType<typeof startMock>> | null = null
            let model = process.env.JUDGE_MODEL ?? 'mock'
            if (!LIVE) { mock = await startMock({ mode: 'ok', delayMs: 150, accuracy: 0.9 }); url = mock.url; model = 'mock' }
            else if (!process.env[KEY_ENV]) throw new Error(`${KEY_ENV} is not set`)
            const sink = path.join(dir, 'calls.jsonl')
            fs.writeFileSync(sink, '')
            let usd = 0
            let stoppedBy: string | null = null
            try {
                outer: for (let ci_ = 0; ci_ < chats.length; ci_++) {
                    const c = cases[ci_]
                    for (const q of queriesOf(chats[ci_])) {
                        const rel = relevantUnits(c, q)
                        for (const engine of ENGINES) {
                            if (usd >= MAX_USD) { stoppedBy = `--max-usd ${MAX_USD} reached`; break outer }
                            const order = rankQuery(c, q.text, engine).order
                            const cand = order.slice(0, CANDIDATES)
                            const extra = LIVE ? {} : { 'x-bench-gold': cand.map((u) => (rel.has(u) ? '1' : '0')).join(',') }
                            const res = await judge({ url, model, timeoutMs: TIMEOUT_MS, extraHeaders: extra }, guard, q.text, cand.map((u) => u.text))
                            if (res.reason.startsWith('guard:')) { stoppedBy = res.reason; break outer }
                            usd += res.cost ?? 0
                            // An account or quota refusal is not the model's behaviour and repeats on every call: stop instead of sending more.
                            if (/^http (401|402|403|429)/.test(res.reason)) { stoppedBy = res.reason.slice(0, 60); fs.appendFileSync(sink, JSON.stringify({ chat: ci_, qid: q.id, kind: q.kind, lang: chats[ci_].lang, engine, scores: null, reason: res.reason.slice(0, 80), ms: res.ms, cost: null, inTok: null, outTok: null }) + String.fromCharCode(10)); break outer }
                            const call: Call = { chat: ci_, qid: q.id, kind: q.kind, lang: chats[ci_].lang, engine, scores: res.scores, reason: res.reason.slice(0, 80), ms: res.ms, cost: res.cost ?? null, inTok: res.inTok ?? null, outTok: res.outTok ?? null }
                            fs.appendFileSync(sink, JSON.stringify(call) + '\n')
                            calls.push(call)
                        }
                    }
                }
            } finally {
                if (mock) await mock.close()
            }
            Object.assign(meta, { model, url: LIVE ? url : 'offline mock', live: LIVE, requestsUsed: guard.used, reportedUsd: usd, stoppedBy })
        }

        // Analysis. A call whose wait exceeds a simulated limit counts as a fallback (baseline order, no change).
        // Calls refused for account reasons (credit, auth, quota) say nothing about the model or the pipeline: left out of every row, and counted here.
        const refused = calls.filter((c) => /^http (401|402|403|429)/.test(c.reason))
        meta.refusedForAccount = refused.length
        calls = calls.filter((c) => !refused.includes(c))
        const byKey = new Map<string, Call>()
        for (const c of calls) byKey.set(`${c.chat}|${c.qid}|${c.engine}`, c)
        const results: Record<string, ReturnType<typeof summarize>> = {}
        const limits = [...new Set([TIMEOUT_MS, ...LIMITS_MS])].sort((a, b) => a - b)
        const variants: Array<{ name: string, mode: 'rerank' | 'filter', min: number }> = [{ name: 'rerank', mode: 'rerank', min: 0 }, ...THRESHOLDS.map((t) => ({ name: `filter@${t}`, mode: 'filter' as const, min: t }))]
        const rowsBy = new Map<string, Row[]>()
        for (let ci_ = 0; ci_ < chats.length; ci_++) {
            const c = cases[ci_]
            for (const q of queriesOf(chats[ci_])) {
                const rel = relevantUnits(c, q)
                for (const engine of ENGINES) {
                    const call = byKey.get(`${ci_}|${q.id}|${engine}`)
                    if (!call) continue
                    const order = rankQuery(c, q.text, engine).order
                    const base = scoreOrder(order, rel, await packOrder(c, order, BUDGET))
                    for (const limit of limits) {
                        const scores = call.scores && call.ms <= limit ? call.scores : null
                        for (const v of variants) {
                            const applied = applyScores(order, scores, v.mode, v.min)
                            const judged = scoreOrder(applied.order, rel, await packOrder(c, applied.inject, BUDGET))
                            const row: Row = { base, judged, ok: scores !== null }
                            const groups = ['all', q.kind, `lang:${chats[ci_].lang}`, `${chats[ci_].lang}/${q.kind}`]
                            for (const g of groups) {
                                const k = `${limit}|${engine}|${v.name}|${g}`
                                if (!rowsBy.has(k)) rowsBy.set(k, [])
                                rowsBy.get(k)!.push(row)
                            }
                        }
                    }
                }
            }
        }
        for (const [k, v] of rowsBy) results[k] = summarize(v)

        const okCalls = calls.filter((c) => c.scores)
        const ms = calls.map((c) => c.ms).sort((a, b) => a - b)
        const okMs = okCalls.map((c) => c.ms).sort((a, b) => a - b)
        const reasons: Record<string, number> = {}
        for (const c of calls) if (!c.scores) reasons[c.reason.replace(/\d+/g, 'N').slice(0, 40)] = (reasons[c.reason.replace(/\d+/g, 'N').slice(0, 40)] ?? 0) + 1
        const lat = {
            calls: calls.length, ok: okCalls.length,
            msP50: percentile(ms, 50), msP95: percentile(ms, 95), okMsP50: percentile(okMs, 50), okMsP95: percentile(okMs, 95), okMsMax: okMs[okMs.length - 1] ?? 0,
            under: Object.fromEntries(limits.map((l) => [String(l), calls.filter((c) => c.scores && c.ms <= l).length / Math.max(1, calls.length)])),
            costPerOkCall: okCalls.length ? okCalls.reduce((t, c) => t + (c.cost ?? 0), 0) / okCalls.length : null,
            inTokMean: mean(okCalls.map((c) => c.inTok ?? 0).filter((x) => x > 0)),
            reasons,
        }
        const report = {
            issue: 993, generatedAt: new Date().toISOString(),
            note: 'Synthetic data only. Deltas are against the same baseline order, per query, with a fallback (no change) counted for every call that failed or, in a simulated-limit row, waited longer than the limit. Latency is best case for this PC and network, not a phone.',
            hardware: { cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length, ramGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10, node: process.version, platform: `${os.platform()} ${os.release()}` },
            settings: { chats: CHATS, records: RECORDS, facts: FACTS, budget: BUDGET, candidates: CANDIDATES, timeoutMs: TIMEOUT_MS, limitsMs: limits, thresholds: THRESHOLDS, maxUsd: MAX_USD, queriesPerChat: LIMIT_QUERIES || 'all' },
            meta, lat, results,
        }
        fs.writeFileSync(path.join(dir, 'judge-full.json'), JSON.stringify(report, null, 2))
        const f = (x: number, d = 3) => x.toFixed(d)
        const c3 = (x: { mean: number, lo: number, hi: number }) => `${x.mean >= 0 ? '+' : ''}${f(x.mean)} [${f(x.lo)}, ${f(x.hi)}]`
        const lines = [`calls ${lat.calls}, ok ${lat.ok}; wait p50 / p95 ${f(lat.msP50, 0)} / ${f(lat.msP95, 0)} ms (ok calls ${f(lat.okMsP50, 0)} / ${f(lat.okMsP95, 0)}, max ${f(lat.okMsMax, 0)}); share ok within each limit: ${JSON.stringify(lat.under)}; cost per ok call ${lat.costPerOkCall ?? 'n/a'}; mean input tokens ${f(lat.inTokMean, 0)}; failures ${JSON.stringify(lat.reasons)}`, '',
            '| limit ms | engine | variant | group | n | judge used | dP@1 [95% CI] | dP@5 [95% CI] | dR@10 [95% CI] | dPackRecall [95% CI] | injected tokens change |', '|---|---|---|---|---|---|---|---|---|---|---|']
        for (const [k, a] of Object.entries(results)) { const [limit, engine, variant, group] = k.split('|'); if (!['all', 'lang:en', 'lang:ko', 'direct', 'partial', 'paraphrase'].includes(group)) continue; lines.push(`| ${limit} | ${engine} | ${variant} | ${group} | ${a.n} | ${f(a.used, 2)} | ${c3(a.dP1)} | ${c3(a.dP5)} | ${c3(a.dR10)} | ${c3(a.dPackRecall)} | ${f(a.tokensChange * 100, 1)}% |`) }
        fs.writeFileSync(path.join(dir, 'judge-full.md'), lines.join('\n') + '\n')
        expect(calls.length).toBeGreaterThan(0)
    }, 3 * 3600_000)
})
