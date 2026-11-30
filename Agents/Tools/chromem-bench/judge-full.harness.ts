// @vitest-environment node
// ChroMemory judge, full run (#993 follow-up to #986). Do not run it directly: use `judge-full-run.mjs`, which owns the flags
// and the spend guard (this file also refuses an out-of-bounds leg itself, through `validateLeg`). Every query of the corpus
// (both languages, all chats) goes through the judge once per engine (lexical and hybrid): 6 chats x 72 queries x 2 engines
// = 864 requests per model at the default corpus. The raw scores of every call are written to `calls.jsonl` (no passage
// text), so thresholds and the latency limit are analysed afterwards WITHOUT further requests: `--replay <dir>` recomputes
// the report from a saved `calls.jsonl` offline and free; `--compare <dir>` also pairs it with a second saved run.
//
// What this adds over judge.harness.ts: all queries, not 9; per-call latency kept raw so a limit (the 800 ms the app would
// use) is simulated afterwards from an uncensored run (the call is given a long timeout; a call over the simulated limit
// counts as a fallback); a filter threshold sweep and a keep-top-k sweep; per-language and per-kind rows; 95% intervals over
// queries; a hard dollar cap (`--max-usd`) next to the request cap; a candidate width and an optional recent-chat block.
// Two more modes send a handful of requests of one query: `probe` (one run per candidate width, to find the question limit)
// and `burst` (waves of concurrent requests, to see rate limiting). Their rows are built only from judge's scrubbed fields.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { makeCorpus } from './dataset.mjs'
import { contextTurns } from './context.mjs'
import { BURST_CAP, CANDIDATES, DECISION_URL, DEFAULT_BURST_STEPS, DEFAULT_PROBE_WIDTHS, KEY_ENV, SpendGuard, applyScores, burst, judge, judgeSender, parseSteps, probe, replayUnmatched, scrub, stopReason, validateLeg } from './judge.mjs'
import { startMock } from './judge-mock.mjs'
import { mean, percentile } from './metrics.mjs'
import { buildCase, packOrder, rankQuery, relevantUnits, type BenchChat, type EngineName } from './engine'
import { scoreOrder, type QueryScore } from './score'

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const num = (k: string, d: number): number => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d }
// A list of numbers kept as typed (an empty item or a word becomes 0 or NaN) so validateLeg can refuse it.
const list = (k: string): number[] | undefined => (process.env[k] === undefined ? undefined : process.env[k] === '' ? [] : process.env[k]!.split(',').map((s) => Number(s.trim())))
const CHATS = num('CHROMEM_CHATS', 3)
const RECORDS = num('CHROMEM_RECORDS', 600)
const FACTS = num('CHROMEM_FACTS', 24)
const BUDGET = num('CHROMEM_BUDGET', 2400)
const TIMEOUT_MS = num('JUDGE_TIMEOUT_MS', 2000)
const LIMITS_MS = (process.env.JUDGE_LIMITS_MS ?? '800').split(',').map(Number).filter((x) => x > 0)
const THRESHOLDS = (process.env.JUDGE_THRESHOLDS ?? '1,1.5,2').split(',').map(Number).filter((x) => x >= 0)
const TOPKS = list('JUDGE_TOPK') ?? []
const MAX_USD = num('JUDGE_MAX_USD', 0.5)
const LIMIT_QUERIES = num('JUDGE_QUERIES_PER_CHAT', 0) // 0 = every query
const LIVE = process.env.JUDGE_FULL_LIVE === '1'
const REPLAY = process.env.JUDGE_REPLAY ?? ''
const COMPARE = process.env.JUDGE_COMPARE ?? ''
const MODE = process.env.JUDGE_MODE ?? 'full'
const WIDTH = process.env.JUDGE_WIDTH === undefined ? CANDIDATES : Number(process.env.JUDGE_WIDTH)
const CONTEXT = process.env.JUDGE_CONTEXT ?? 'none'
const MOCK_MODE = process.env.JUDGE_MOCK_MODE || undefined
const CAP = process.env.JUDGE_MAX_REQUESTS === undefined ? undefined : Number(process.env.JUDGE_MAX_REQUESTS)
const PROBE_WIDTHS = list('JUDGE_PROBE_WIDTHS') ?? DEFAULT_PROBE_WIDTHS
const PER_WIDTH = process.env.JUDGE_PROBE_PER_WIDTH === undefined ? 2 : Number(process.env.JUDGE_PROBE_PER_WIDTH)
const BURST_STEPS = parseSteps(process.env.JUDGE_BURST_STEPS ?? DEFAULT_BURST_STEPS)
const ENGINES: EngineName[] = ['lexical', 'hybrid']
const FALLBACK_MODES = ['rerank', 'filter', 'top'] as const

function outDir(): string {
    const dir = path.resolve(process.env.JUDGE_OUT ?? path.join(os.tmpdir(), 'chromem-judge-full-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('JUDGE_OUT must be outside the repository')
    return dir
}

interface Call { chat: number, qid: string, kind: string, lang: string, engine: EngineName, scores: number[] | null, reason: string, ms: number, cost: number | null, inTok: number | null, outTok: number | null, width?: number, ctx?: string }
interface Row { qk: string, base: QueryScore, judged: QueryScore, ok: boolean }
interface Variant { name: string, mode: 'rerank' | 'filter' | 'top', min: number, k: number }
type Judged = Awaited<ReturnType<typeof judge>>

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
        dP1: del((s) => s.p1), dP5: del((s) => s.p5), dR10: del((s) => s.r10), dR30: del((s) => s.r30), dPackRecall: del((s) => s.packRecall),
        tokensBase: baseTok,
        tokensChange: baseTok ? mean(rows.map((r) => r.judged.packTokens)) / baseTok - 1 : 0,
    }
}

const f3 = (x: number, d = 3) => x.toFixed(d)
const c3 = (x: { mean: number, lo: number, hi: number }) => `${x.mean >= 0 ? '+' : ''}${f3(x.mean)} [${f3(x.lo)}, ${f3(x.hi)}]`
const SHOWN_GROUPS = ['all', 'lang:en', 'lang:ko', 'direct', 'partial', 'paraphrase']
const TABLE_HEAD = ['| limit ms | engine | variant | group | n | judge used | dP@1 [95% CI] | dP@5 [95% CI] | dR@10 [95% CI] | dR@30 [95% CI] | dPackRecall [95% CI] | injected tokens change |', '|---|---|---|---|---|---|---|---|---|---|---|---|']
const tableRows = (results: Record<string, ReturnType<typeof summarize>>): string[] => {
    const lines: string[] = []
    for (const [k, a] of Object.entries(results)) { const [limit, engine, variant, group] = k.split('|'); if (!SHOWN_GROUPS.includes(group)) continue; lines.push(`| ${limit} | ${engine} | ${variant} | ${group} | ${a.n} | ${f3(a.used, 2)} | ${c3(a.dP1)} | ${c3(a.dP5)} | ${c3(a.dR10)} | ${c3(a.dR30)} | ${c3(a.dPackRecall)} | ${f3(a.tokensChange * 100, 1)}% |`) }
    return lines
}

/** One row per (limit, engine, variant, group) key and query, from the saved calls. A call that failed or waited past a limit is a fallback row. */
async function analyse(calls: Call[], chats: BenchChat[], cases: ReturnType<typeof buildCase>[], queriesOf: (c: BenchChat) => BenchChat['queries'], limits: number[], variants: Variant[]): Promise<Map<string, Row[]>> {
    const byKey = new Map<string, Call>()
    for (const c of calls) byKey.set(`${c.chat}|${c.qid}|${c.engine}`, c)
    const rowsBy = new Map<string, Row[]>()
    for (let ci_ = 0; ci_ < chats.length; ci_++) {
        const c = cases[ci_]
        for (const q of queriesOf(chats[ci_])) {
            const rel = relevantUnits(c, q)
            for (const engine of ENGINES) {
                const qk = `${ci_}|${q.id}|${engine}`
                const call = byKey.get(qk)
                if (!call) continue
                const order = rankQuery(c, q.text, engine).order
                const base = scoreOrder(order, rel, await packOrder(c, order, BUDGET))
                for (const limit of limits) {
                    const scores = call.scores && call.ms <= limit ? call.scores : null
                    for (const v of variants) {
                        const applied = applyScores(order, scores, v.mode, v.min, v.k)
                        const judged = scoreOrder(applied.order, rel, await packOrder(c, applied.inject, BUDGET))
                        const row: Row = { qk, base, judged, ok: scores !== null }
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
    return rowsBy
}

/** The fields of one judge call that may be stored: all of them already went through scrub inside judge(). */
const storable = (res: Judged) => ({ status: res.status ?? null, ms: res.ms, ok: res.scores !== null, reason: res.reason.slice(0, 80), answers: res.answers ?? null, retryAfter: res.retryAfter ?? null, errBody: res.errBody ?? null, errKeys: res.errKeys ?? null, inTok: res.inTok ?? null, outTok: res.outTok ?? null, cost: res.cost ?? null })

describe('chromem judge, full run', () => {
    test('runs every query (or replays saved calls) and reports', async () => {
        const url0 = process.env.JUDGE_URL ?? DECISION_URL
        const problems = validateLeg({ mode: MODE, live: LIVE, cap: CAP, usd: LIVE ? MAX_USD : undefined, width: WIDTH, widths: MODE === 'probe' ? PROBE_WIDTHS : undefined, perWidth: MODE === 'probe' ? PER_WIDTH : undefined, steps: MODE === 'burst' ? BURST_STEPS : undefined, topks: TOPKS, context: CONTEXT, url: LIVE ? url0 : undefined, mockMode: MOCK_MODE })
        if (REPLAY && LIVE) problems.push('a replay cannot be live')
        if (REPLAY && MODE !== 'full') problems.push('a replay needs the full mode')
        if (COMPARE && !REPLAY) problems.push('--compare needs --replay')
        if (problems.length) throw new Error(`leg refused: ${problems.join('; ')}`)

        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        const chats = makeCorpus({ chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        const cases = chats.map((c) => buildCase(c))
        const queriesOf = (c: BenchChat) => (LIMIT_QUERIES ? c.queries.slice(0, LIMIT_QUERIES) : c.queries)
        const keys = chats.flatMap((c, i) => queriesOf(c).flatMap((q) => ENGINES.map((e) => `${i}|${q.id}|${e}`)))
        const readCalls = (d: string): Call[] => fs.readFileSync(path.join(path.resolve(d), 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
        const accountRefusal = (c: Call) => /^http (401|402|403|429)/.test(c.reason)

        let calls: Call[] = []
        let unmatched = 0
        const meta: Record<string, unknown> = {}
        if (REPLAY) {
            calls = readCalls(REPLAY)
            meta.replayOf = path.resolve(REPLAY)
            // A plain replay of a run that stopped early or had refused calls is valid (missing keys are only counted); calls of
            // another width are not a replay of this width, and a --compare pairs queries, so it needs every key of both runs.
            const kept = calls.filter((c) => !accountRefusal(c))
            const widthBad = replayUnmatched(kept, [], WIDTH)
            meta.replayMissingKeys = replayUnmatched(kept, keys, WIDTH) - widthBad
            unmatched = COMPARE ? widthBad + (meta.replayMissingKeys as number) : widthBad
        } else {
            const guard = new SpendGuard({ spendOk: process.env.JUDGE_SPEND_OK === '1', maxRequests: Number(process.env.JUDGE_MAX_REQUESTS) })
            let url = url0
            let mock: Awaited<ReturnType<typeof startMock>> | null = null
            let model = process.env.JUDGE_MODEL ?? 'mock'
            if (!LIVE) { mock = await startMock({ mode: MOCK_MODE ?? 'ok', delayMs: 150, accuracy: 0.9 }); url = mock.url; model = 'mock' }
            else if (!process.env[KEY_ENV]) throw new Error(`${KEY_ENV} is not set`)
            const state = { usd: 0, maxUsd: MAX_USD }
            let reported = 0
            let stoppedBy: string | null = null
            const goldHeader = (cand: unknown[], rel: Set<unknown>) => (LIVE ? {} : { 'x-bench-gold': cand.map((u) => (rel.has(u) ? '1' : '0')).join(',') })
            const cfgFor = (extraHeaders: Record<string, string>, context: ReturnType<typeof contextTurns> | []) => ({ url, model, timeoutMs: TIMEOUT_MS, extraHeaders, context })
            const stopWave = (rs: Judged[]) => { const why = stopReason(state, ...rs); if (why) stoppedBy = scrub(why, 60); return why !== '' }
            try {
                if (MODE === 'full') {
                    const sink = path.join(dir, 'calls.jsonl')
                    fs.writeFileSync(sink, '')
                    outer: for (let ci_ = 0; ci_ < chats.length; ci_++) {
                        const c = cases[ci_]
                        for (const q of queriesOf(chats[ci_])) {
                            const rel = relevantUnits(c, q)
                            for (const engine of ENGINES) {
                                const order = rankQuery(c, q.text, engine).order
                                const cand = order.slice(0, WIDTH)
                                const context = CONTEXT === 'none' ? [] : contextTurns(chats[ci_], q, CONTEXT)
                                const res = await judge(cfgFor(goldHeader(cand, rel), context), guard, q.text, cand.map((u) => u.text))
                                if (res.reason.startsWith('guard:')) { stoppedBy = scrub(res.reason, 60); break outer }
                                reported += res.cost ?? 0
                                const call: Call = { chat: ci_, qid: q.id, kind: q.kind, lang: chats[ci_].lang, engine, scores: res.scores, reason: res.reason.slice(0, 80), ms: res.ms, cost: res.cost ?? null, inTok: res.inTok ?? null, outTok: res.outTok ?? null, width: WIDTH, ctx: CONTEXT }
                                // An account or quota refusal is not the model's behaviour and repeats on every call: record it without a cost and stop instead of sending more.
                                if (accountRefusal(call)) fs.appendFileSync(sink, JSON.stringify({ ...call, scores: null, cost: null, inTok: null, outTok: null }) + '\n')
                                else { fs.appendFileSync(sink, JSON.stringify(call) + '\n'); calls.push(call) }
                                if (stopWave([res])) break outer
                            }
                        }
                    }
                } else {
                    // probe and burst send one query (the first of the first chat, hybrid order) so every request is comparable.
                    const c = cases[0]
                    const queries = queriesOf(chats[0])
                    const orderOf = (i: number) => rankQuery(c, queries[i % queries.length].text, 'hybrid').order
                    const baseline = new Map<number, { order: ReturnType<typeof orderOf>, picks: unknown[] }>()
                    const baselineOf = async (i: number) => {
                        if (!baseline.has(i)) { const order = orderOf(i); baseline.set(i, { order, picks: (await packOrder(c, order, BUDGET)).picks }) }
                        return baseline.get(i)!
                    }
                    const textsFor = (i: number, width: number) => orderOf(i).slice(0, width)
                    const goldFor = (i: number, width: number) => goldHeader(textsFor(i, width), relevantUnits(c, queries[i % queries.length]))
                    const ctxFor = (i: number) => (CONTEXT === 'none' ? [] : contextTurns(chats[0], queries[i % queries.length], CONTEXT))
                    // A call that did not score must change nothing, whatever the mode.
                    const assertFallback = async (res: Judged, i: number) => {
                        if (res.scores) return
                        const b = await baselineOf(i)
                        for (const mode of FALLBACK_MODES) {
                            const applied = applyScores(b.order, res.scores, mode, 1.5, 5)
                            expect(applied.order).toBe(b.order)
                            expect(applied.inject).toBe(b.order)
                            expect((await packOrder(c, applied.inject, BUDGET)).picks).toEqual(b.picks)
                        }
                    }
                    const rows: Array<Record<string, unknown>> = []
                    if (MODE === 'probe') {
                        const items = PROBE_WIDTHS.flatMap((width) => Array.from({ length: PER_WIDTH }, (_, i) => ({ width, i })))
                        const done = await probe(items, (item) => judge(cfgFor(goldFor(item.i, item.width), ctxFor(item.i)), guard, queries[item.i % queries.length].text, textsFor(item.i, item.width).map((u) => u.text)), stopWave)
                        for (const { item, res } of done) { rows.push({ width: item.width, i: item.i, ...storable(res) }); await assertFallback(res, item.i) }
                    } else {
                        const cap = LIVE ? (CAP as number) : BURST_CAP
                        const texts = textsFor(0, WIDTH).map((u) => u.text)
                        const sender = judgeSender(cfgFor(goldFor(0, WIDTH), ctxFor(0)), guard, queries[0].text, texts)
                        const done = await burst(BURST_STEPS, cap, sender, stopWave, { followUp: true })
                        for (const { step, conc, wave, idx, followUp, res } of done.rows) { rows.push({ step, conc, wave, idx, followUp, ...storable(res) }); await assertFallback(res, 0) }
                        meta.burstSent = done.sent
                    }
                    fs.writeFileSync(path.join(dir, `${MODE}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
                    meta.rows = rows.length
                    meta.statuses = rows.reduce<Record<string, number>>((t, r) => { const k = String(r.status ?? 'none'); t[k] = (t[k] ?? 0) + 1; return t }, {})
                    meta.okByWidth = MODE === 'probe' ? PROBE_WIDTHS.map((w) => ({ width: w, requests: rows.filter((r) => r.width === w).length, ok: rows.filter((r) => r.width === w && r.ok).length })) : undefined
                    expect(rows.length).toBeGreaterThan(0)
                }
            } finally {
                if (mock) { meta.mockRequests = mock.requests; meta.mockMaxInFlight = mock.maxInFlight; await mock.close() }
            }
            Object.assign(meta, { mode: MODE, model, url: LIVE ? url : 'offline mock', live: LIVE, requestsUsed: guard.used, reportedUsd: reported, chargedUsd: state.usd, stoppedBy })
        }

        // Analysis. A call whose wait exceeds a simulated limit counts as a fallback (baseline order, no change).
        // Calls refused for account reasons (credit, auth, quota) say nothing about the model or the pipeline: left out of every row, and counted here.
        const refused = calls.filter(accountRefusal)
        meta.refusedForAccount = refused.length
        calls = calls.filter((c) => !refused.includes(c))
        const results: Record<string, ReturnType<typeof summarize>> = {}
        const paired: Record<string, ReturnType<typeof summarize>> = {}
        const limits = [...new Set([TIMEOUT_MS, ...LIMITS_MS])].sort((a, b) => a - b)
        const variants: Variant[] = [{ name: 'rerank', mode: 'rerank', min: 0, k: Infinity }, ...THRESHOLDS.map((t) => ({ name: `filter@${t}`, mode: 'filter' as const, min: t, k: Infinity })), ...TOPKS.map((k) => ({ name: `top@${k}`, mode: 'top' as const, min: 0, k }))]
        const rowsBy = MODE === 'full' ? await analyse(calls, chats, cases, queriesOf, limits, variants) : new Map<string, Row[]>()
        for (const [k, v] of rowsBy) results[k] = summarize(v)
        let compareCalls: Call[] = []
        if (REPLAY && COMPARE) {
            compareCalls = readCalls(COMPARE).filter((c) => !accountRefusal(c))
            const cmpWidth = compareCalls.find((c) => c.scores)?.scores?.length ?? WIDTH
            unmatched += replayUnmatched(compareCalls, keys, cmpWidth)
            meta.compareOf = path.resolve(COMPARE)
            meta.compareWidth = cmpWidth
            const other = await analyse(compareCalls, chats, cases, queriesOf, limits, variants)
            for (const [k, mine] of rowsBy) {
                const theirs = new Map((other.get(k) ?? []).map((r) => [r.qk, r]))
                // base is the compared run's own judged result, so the delta is this run minus the other, per query.
                const pairs = mine.filter((r) => theirs.has(r.qk)).map((r) => ({ qk: r.qk, base: theirs.get(r.qk)!.judged, judged: r.judged, ok: r.ok }))
                paired[k] = summarize(pairs)
            }
        }
        meta.unmatchedForReplay = unmatched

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
            outTokMean: mean(okCalls.map((c) => c.outTok ?? 0).filter((x) => x > 0)),
            reasons,
        }
        const report = {
            issue: 993, generatedAt: new Date().toISOString(),
            note: 'Synthetic data only. Deltas are against the same baseline order, per query, with a fallback (no change) counted for every call that failed or, in a simulated-limit row, waited longer than the limit. Latency is best case for this PC and network, not a phone.',
            hardware: { cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length, ramGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10, node: process.version, platform: `${os.platform()} ${os.release()}` },
            settings: { mode: MODE, chats: CHATS, records: RECORDS, facts: FACTS, budget: BUDGET, candidates: CANDIDATES, width: WIDTH, context: CONTEXT, timeoutMs: TIMEOUT_MS, limitsMs: limits, thresholds: THRESHOLDS, topks: TOPKS, maxUsd: MAX_USD, queriesPerChat: LIMIT_QUERIES || 'all' },
            meta, lat, results, paired,
        }
        fs.writeFileSync(path.join(dir, 'judge-full.json'), JSON.stringify(report, null, 2))
        const lines = [`mode ${MODE}, width ${WIDTH}, context ${CONTEXT}; calls ${lat.calls}, ok ${lat.ok}; wait p50 / p95 ${f3(lat.msP50, 0)} / ${f3(lat.msP95, 0)} ms (ok calls ${f3(lat.okMsP50, 0)} / ${f3(lat.okMsP95, 0)}, max ${f3(lat.okMsMax, 0)}); share ok within each limit: ${JSON.stringify(lat.under)}; cost per ok call ${lat.costPerOkCall ?? 'n/a'}; mean tokens in ${f3(lat.inTokMean, 0)} out ${f3(lat.outTokMean, 0)}; failures ${JSON.stringify(lat.reasons)}`, '', `meta ${JSON.stringify(meta)}`, '', ...TABLE_HEAD, ...tableRows(results)]
        if (Object.keys(paired).length) lines.push('', 'Paired against the compared run (this run minus that run, per query):', '', ...TABLE_HEAD, ...tableRows(paired))
        fs.writeFileSync(path.join(dir, 'judge-full.md'), lines.join('\n') + '\n')
        if (MODE === 'full') expect(calls.length > 0 || meta.stoppedBy != null).toBe(true)
        // A replay (or compare) against calls of another width, or with queries missing, is not a replay of that run.
        expect(unmatched).toBe(0)
    }, 3 * 3600_000)
})
