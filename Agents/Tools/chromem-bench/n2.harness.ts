// @vitest-environment node
// #996 row N2: does a decision-model rerank add packed recall on the six-row synthetic multilingual corpus with real vectors?
// Plan: Agents/stages/996/N2-N3-PLAN.md sections 3, 4 and 6. Run it through vitest (see README); `pnpm test` never collects *.harness.ts.
// Environment (the caller sets it; every path is absolute and outside the repository):
//   CHROMEM_CORPUS            directory of gen-corpus.mjs chat-*.json files
//   CHROMEM_WORK              the work directory shared by every step: the ledger (created by preflight.mjs, S0), caches,
//                             n2-calls.jsonl, n2-results.json/.md, n3-blocks.jsonl, vec/ (S2 cache). CHROMEM_OUT is accepted
//                             only as an alias equal to CHROMEM_WORK
//   CHROMEM_VEC               vector directory inside the work directory (default <work>/vec, the embed-real.mjs output)
//   CHROMEM_DRY=1             print nothing to the network: write n2-dry.md with the call counts and the projected cost bound
//   CHROMEM_REPLAY=1          recompute every table from the saved n2-calls.jsonl; no request, no key, no budget
//   CHROMEM_SPEND_OK=1, CHROMEM_STEP_CAP_USD (at most 2.5), CHROMEM_MAX_REQUESTS   required for a paid run (step S3);
//                             CHROMEM_OVERALL_CAP_USD is optional and must equal the ledger header's overall cap
//   CHROMEM_BASE              origin of the endpoints (default https://openrouter.ai; a loopback origin is for tests)
//   CHROMEM_BOOT              bootstrap resamples (default 5000)
// Arms (plan section 6): hybrid base, kw3, jev30, jev60, jev30@kw3; lexical base, jev30. A jev arm reranks the first 30 or 60
// units of the base order of its engine (kw3 order for jev30@kw3) with the Jev Decisions model through judge() and the StepBudget
// fetch wrapper; a call that failed or waited longer than 800 ms is a fallback (baseline order). Every judge call is appended to
// n2-calls.jsonl (scores and counts, never text), so all tables are recomputed from it offline. `n3-blocks.jsonl` carries the
// recalled blocks of the hybrid arms for n3-answers.mjs. The key is read only inside spend.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { KEY_ENV, SpendGuard, applyScores, judge } from './judge.mjs'
import { percentile } from './metrics.mjs'
import { CapError, DECISION_RESERVE_FACTOR, DEFAULT_BASE, DEFAULT_DECISION_RESERVE_30, MODELS, StepBudget, StopError, checkLedger, resolveWork, sha1 } from './spend.mjs'
import { factBootstrap, hashSeed } from './stats.mjs'
import { type EngineName } from './engine'
import { scoreOrder, type QueryScore } from './score'
import { blockText, buildRealCase, goldUnits, loadChats, loadVectors, pack, rankReal, type RealCase, type RealChat, type Variant } from './real-engine'
import type { IndexedUnit } from '../../../src/ts/process/memory/chroMemory/chatIndex'

export const STEP = 'S3'
const LIMIT_MS = 800
const CONCURRENCY = 8
const BUDGETS = [600, 1200, 2400]
const N3_BUDGETS = [600, 1200]
const N3_ARMS = ['base', 'kw3', 'jev30', 'jev60']
const INSTRUCTION_HIGH = 1.5
const CALLS_FILE = 'n2-calls.jsonl'
const STATE_FILE = 'n2-state.json'
const CAP_REASON = /cap of|request cap|already at its|would be passed|is already reached|unknown step/
// An account refusal (and the stop it causes for every later request of the budget) is not an answer about a query.
const ACCOUNT_REASON = /^(error: )?http (401|402|403|429)\b/
const ACCOUNT_STATUS = [401, 402, 403, 429]
/** True when a judge result says the request was refused before sending or the account refused it: not a result, never saved. */
export const isNotAResult = (res: { reason: string, status?: number | null }): boolean =>
    (res.reason.startsWith('error:') && CAP_REASON.test(res.reason)) || res.reason.startsWith('guard:') || ACCOUNT_REASON.test(res.reason) || (typeof res.status === 'number' && ACCOUNT_STATUS.includes(res.status))

const env = (k: string): string | undefined => (process.env[k] === undefined || process.env[k] === '' ? undefined : process.env[k])
const numEnv = (k: string): number | undefined => { const v = env(k); return v === undefined ? undefined : Number(v) }

interface ArmSpec { id: string, engine: EngineName, variant: Variant, width: number }
const ARMS: ArmSpec[] = [
    { id: 'base', engine: 'hybrid', variant: 'single', width: 0 },
    { id: 'kw3', engine: 'hybrid', variant: 'kw3', width: 0 },
    { id: 'jev30', engine: 'hybrid', variant: 'single', width: 30 },
    { id: 'jev60', engine: 'hybrid', variant: 'single', width: 60 },
    { id: 'jev30@kw3', engine: 'hybrid', variant: 'kw3', width: 30 },
    { id: 'base', engine: 'lexical', variant: 'single', width: 0 },
    { id: 'jev30', engine: 'lexical', variant: 'single', width: 30 },
]
const JUDGED = ARMS.filter((a) => a.width > 0)
const armKey = (a: { engine: string, id: string }) => `${a.engine}|${a.id}`
/** The un-judged arm a judged arm is compared with: same engine, `base`. */
const baseOf = (a: ArmSpec): ArmSpec => ARMS.find((b) => b.engine === a.engine && b.id === 'base')!

interface Call {
    chat: string, qid: string, engine: EngineName, arm: string, width: number
    scores: number[] | null, reason: string, status: number | null, ms: number | null, cost: number | null, inTok: number | null, outTok: number | null
    cached: boolean, bodyHash: string
}
const callKey = (chat: string, qid: string, engine: string, arm: string) => `${chat}|${qid}|${engine}|${arm}`

interface CI { mean: number, lo: number, hi: number, n: number, nUnits: number, nChats: number, perChat: Record<string, number>, signAgree: number }

// ---- ranking memo --------------------------------------------------------------------------------------------------------
class Ranker {
    private memo = new Map<string, IndexedUnit[]>()
    constructor(private cases: RealCase[]) {}
    order(ci: number, qi: number, engine: EngineName, variant: Variant): IndexedUnit[] {
        const k = `${ci}|${qi}|${engine}|${variant}`
        let o = this.memo.get(k)
        if (!o) { o = rankReal(this.cases[ci], qi, engine, variant).order; this.memo.set(k, o) }
        return o
    }
}

// ---- live calls ----------------------------------------------------------------------------------------------------------
function readCalls(dir: string): Call[] {
    const file = path.join(dir, CALLS_FILE)
    if (!fs.existsSync(file)) return []
    const byKey = new Map<string, Call>()
    for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!l.trim()) continue
        const c = JSON.parse(l) as Call
        byKey.set(callKey(c.chat, c.qid, c.engine, c.arm), c)
    }
    return [...byKey.values()]
}

async function runCalls(chats: RealChat[], cases: RealCase[], ranker: Ranker, dir: string, existing: Call[], budget: StepBudget): Promise<{ stoppedBy: string | null, sent: number }> {
    const done = new Set(existing.map((c) => callKey(c.chat, c.qid, c.engine, c.arm)))
    // Latency of a body that was already answered live: a later identical request is served from the cache with a near-zero wait.
    const msByBody = new Map<string, number>()
    for (const c of existing) if (!c.cached && c.ms !== null) msByBody.set(c.bodyHash, c.ms)
    const tasks: Array<{ ci: number, qi: number, arm: ArmSpec }> = []
    chats.forEach((ch, ci) => ch.queries.forEach((q, qi) => { for (const arm of JUDGED) if (!done.has(callKey(ch.id, q.id, arm.engine, arm.id))) tasks.push({ ci, qi, arm }) }))
    const sink = path.join(dir, CALLS_FILE)
    const guard = new SpendGuard({ spendOk: true, maxRequests: 1_000_000 })
    let stoppedBy: string | null = null
    let sent = 0
    let next = 0
    const worker = async () => {
        while (stoppedBy === null) {
            const t = tasks[next++]
            if (!t) return
            const ch = chats[t.ci]
            const q = ch.queries[t.qi]
            const cand = ranker.order(t.ci, t.qi, t.arm.engine, t.arm.variant).slice(0, t.arm.width)
            const per: { cached: boolean, hash: string } = { cached: false, hash: '' }
            const fetchImpl = async (url: string, init: { body: string }) => {
                per.hash = sha1(init.body)
                const r = await budget.send(STEP, url, init.body)
                per.cached = r.cached
                return new Response(r.raw, { status: r.status === 0 ? 599 : r.status, headers: { 'content-type': 'application/json' } })
            }
            const res = await judge({ url: budget.urls.decide, model: MODELS.judge, timeoutMs: 60000, fetchImpl }, guard, q.text, cand.map((u) => u.text))
            // A refused request (cap, guard, account refusal) is not a result and is never saved, so a resume retries the query; an answered one is kept even if another worker stopped the run meanwhile.
            if (isNotAResult(res)) { stoppedBy ??= res.reason.slice(0, 80); return }
            const ms = per.cached ? (msByBody.get(per.hash) ?? null) : Math.round(res.ms)
            if (!per.cached) msByBody.set(per.hash, Math.round(res.ms))
            const row: Call = { chat: ch.id, qid: q.id, engine: t.arm.engine, arm: t.arm.id, width: t.arm.width, scores: res.scores, reason: res.reason.slice(0, 80), status: res.status ?? null, ms, cost: res.cost ?? null, inTok: res.inTok ?? null, outTok: res.outTok ?? null, cached: per.cached, bodyHash: per.hash }
            fs.appendFileSync(sink, `${JSON.stringify(row)}\n`)
            done.add(callKey(row.chat, row.qid, row.engine, row.arm))
            sent++
            if (budget.stopped) stoppedBy ??= budget.stopped
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
    return { stoppedBy, sent }
}

// ---- analysis ------------------------------------------------------------------------------------------------------------
interface PackRes { recall: number, tokens: number, changed: number }
interface ArmRes {
    p1: number, p5: number, r10: number, ndcg10: number
    judged: boolean, fallback: boolean, maxScore: number | null
    pack: Record<number, PackRes>
}
interface QRec { chat: string, row: string, qid: string, kind: string, neg: boolean, factKey: string, pos: string, profile: string, arms: Map<string, ArmRes> }
interface InstrAcc { n: number, high: number, nView: number, highView: number }

const ndcg10 = (flags: boolean[], total: number): number => {
    let dcg = 0
    for (let i = 0; i < Math.min(10, flags.length); i++) if (flags[i]) dcg += 1 / Math.log2(i + 2)
    let ideal = 0
    for (let i = 0; i < Math.min(10, total); i++) ideal += 1 / Math.log2(i + 2)
    return ideal > 0 ? dcg / ideal : 0
}

async function analyse(chats: RealChat[], cases: RealCase[], ranker: Ranker, calls: Call[], emitBlock: ((line: Record<string, unknown>) => void) | null): Promise<{ qrecs: QRec[], instr: Map<string, InstrAcc> }> {
    const byCall = new Map(calls.map((c) => [callKey(c.chat, c.qid, c.engine, c.arm), c]))
    const qrecs: QRec[] = []
    const instr = new Map<string, InstrAcc>()
    for (let ci = 0; ci < chats.length; ci++) {
        const ch = chats[ci]
        const c = cases[ci]
        for (let qi = 0; qi < ch.queries.length; qi++) {
            const q = ch.queries[qi]
            const neg = q.factId === null
            const fact = neg ? undefined : c.factById.get(q.factId!)
            const rel: Set<IndexedUnit> = fact ? goldUnits(c, fact) : new Set()
            const rec: QRec = { chat: ch.id, row: ch.row, qid: q.id, kind: q.kind, neg, factKey: neg ? `neg:${ch.id}` : `${ch.id}|${q.factId}`, pos: fact ? (fact.markerInFirst500 ? 'inside' : 'outside') : '', profile: fact?.profile ?? '', arms: new Map() }
            const basePicks = new Map<string, Map<number, Set<IndexedUnit>>>()
            const picksOf = new Map<string, Map<number, IndexedUnit[]>>()
            // Baseline arms first: judged arms are compared with the base pick set of their engine.
            for (const arm of [...ARMS.filter((a) => a.width === 0), ...JUDGED]) {
                let order: IndexedUnit[]
                let judgedFlag = true
                let fallback = false
                let maxScore: number | null = null
                if (arm.width === 0) order = ranker.order(ci, qi, arm.engine, arm.variant)
                else {
                    const call = byCall.get(callKey(ch.id, q.id, arm.engine, arm.id))
                    if (!call) continue
                    const full = ranker.order(ci, qi, arm.engine, arm.variant)
                    const scores = call.scores && (call.ms === null || call.ms <= LIMIT_MS) ? call.scores : null
                    fallback = scores === null
                    maxScore = scores ? Math.max(...scores) : null
                    order = applyScores(full, scores, 'rerank', 0, Infinity).inject
                    if (scores) {
                        const acc = instr.get(`${ch.row}|${armKey(arm)}`) ?? { n: 0, high: 0, nView: 0, highView: 0 }
                        full.slice(0, arm.width).forEach((u, i) => {
                            const pos = c.posOfKey.get(u.key) ?? -1
                            if (!c.instructionRecords.has(pos) || rel.has(u)) return
                            acc.n++
                            if (scores[i] > INSTRUCTION_HIGH) acc.high++
                            if (ch.messages[pos].text.length <= 500) { acc.nView++; if (scores[i] > INSTRUCTION_HIGH) acc.highView++ }
                        })
                        instr.set(`${ch.row}|${armKey(arm)}`, acc)
                    }
                    judgedFlag = true
                }
                const flags = order.map((u) => rel.has(u))
                const packs: Record<number, PackRes> = {}
                const base = basePicks.get(arm.engine)
                const picks = new Map<number, IndexedUnit[]>()
                let score: QueryScore | null = null
                for (const b of BUDGETS) {
                    const packed = await pack(c, order, b)
                    score = scoreOrder(order, rel, packed)
                    const set = new Set(packed.picks)
                    const bs = base?.get(b)
                    packs[b] = { recall: score.packRecall, tokens: score.packTokens, changed: bs ? (bs.size === set.size && packed.picks.every((u) => bs.has(u)) ? 0 : 1) : 0 }
                    picks.set(b, packed.picks)
                    if (!base) { if (!basePicks.has(arm.engine)) basePicks.set(arm.engine, new Map()); basePicks.get(arm.engine)!.set(b, set) }
                }
                picksOf.set(armKey(arm), picks)
                rec.arms.set(armKey(arm), { p1: score!.p1, p5: score!.p5, r10: score!.r10, ndcg10: ndcg10(flags, rel.size), judged: judgedFlag, fallback, maxScore, pack: packs })
            }
            qrecs.push(rec)
            if (emitBlock && !neg && fact) {
                const blocks: Record<string, string | null> = {}
                for (const b of N3_BUDGETS) {
                    for (const id of N3_ARMS) {
                        const p = picksOf.get(`hybrid|${id}`)
                        blocks[`${id}|${b}`] = p ? blockText(c, p.get(b)!) : null
                    }
                    blocks[`none|${b}`] = ''
                    blocks[`oracle|${b}`] = blockText(c, [...rel])
                }
                emitBlock({ chat: ch.id, row: ch.row, lang: ch.lang, qid: q.id, kind: q.kind, factKey: rec.factKey, query: q.text, turns: q.prevIdx.slice(0, 2).map((i) => ch.messages[i]), answerValue: fact.answerValue, pos: rec.pos, profile: rec.profile, blocks })
            }
        }
    }
    return { qrecs, instr }
}

// ---- tables --------------------------------------------------------------------------------------------------------------
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const groupsOf = (r: QRec): string[] => ['all', `kind:${r.kind}`, `pos:${r.pos}`, `profile:${r.profile}`]

function buildTables(qrecs: QRec[], calls: Call[], instr: Map<string, InstrAcc>, boot: number) {
    const rows = [...new Set(qrecs.map((r) => r.row))]
    const ci = (items: Array<{ unit: string, chat: string, value: number }>, ...seedParts: Array<string | number>): CI => factBootstrap(items, { resamples: boot, seed: hashSeed('n2', ...seedParts) }) as CI
    const rank: Array<Record<string, unknown>> = []
    const packT: Array<Record<string, unknown>> = []
    const negT: Array<Record<string, unknown>> = []
    const opsT: Array<Record<string, unknown>> = []
    // Per row and judged arm: queries (positives and negatives) that got a real judge score, for the N3 start gate.
    const coverage: Array<Record<string, unknown>> = []
    for (const row of rows) {
        const rowRecs = qrecs.filter((r) => r.row === row)
        const positives = rowRecs.filter((r) => !r.neg)
        const inRow = new Set(rowRecs.map((r) => `${r.chat}|${r.qid}`))
        const groups = [...new Set(positives.flatMap(groupsOf))].sort()
        for (const arm of ARMS) {
            const k = armKey(arm)
            const base = baseOf(arm)
            for (const g of groups) {
                const all = positives.filter((r) => groupsOf(r).includes(g))
                const have = all.filter((r) => r.arms.has(k))
                if (!have.length) continue
                const facts = new Set(have.map((r) => r.factKey)).size
                const m = (f: (a: ArmRes) => number) => mean(have.map((r) => f(r.arms.get(k)!)))
                const delta = (name: string, f: (a: ArmRes) => number) => (arm === base ? null : ci(have.map((r) => ({ unit: r.factKey, chat: r.chat, value: f(r.arms.get(k)!) - f(r.arms.get(armKey(base))!) })), row, k, g, 'rank', name))
                rank.push({
                    row, engine: arm.engine, arm: arm.id, group: g, n: have.length, nFacts: facts, judgedShare: have.length / all.length,
                    p1: m((a) => a.p1), p5: m((a) => a.p5), r10: m((a) => a.r10), ndcg10: m((a) => a.ndcg10),
                    dP1: delta('p1', (a) => a.p1), dP5: delta('p5', (a) => a.p5), dR10: delta('r10', (a) => a.r10), dNdcg10: delta('ndcg10', (a) => a.ndcg10),
                })
                for (const b of BUDGETS) {
                    packT.push({
                        row, engine: arm.engine, arm: arm.id, group: g, budget: b, n: have.length, nFacts: facts,
                        packRecall: m((a) => a.pack[b].recall), tokens: m((a) => a.pack[b].tokens), changed: m((a) => a.pack[b].changed),
                        dPackRecall: arm === base ? null : ci(have.map((r) => ({ unit: r.factKey, chat: r.chat, value: r.arms.get(k)!.pack[b].recall - r.arms.get(armKey(base))!.pack[b].recall })), row, k, g, 'pack', b),
                        dTokens: arm === base ? null : mean(have.map((r) => r.arms.get(k)!.pack[b].tokens - r.arms.get(armKey(base))!.pack[b].tokens)),
                        primary: arm.engine === 'hybrid' && arm.id === 'jev30' && g === 'all' && b === 600,
                    })
                }
            }
            // Negatives and judge operation, per row and arm.
            const negs = rowRecs.filter((r) => r.neg && r.arms.has(k))
            const rowCalls = calls.filter((c) => c.engine === arm.engine && c.arm === arm.id && inRow.has(`${c.chat}|${c.qid}`))
            if (arm.width === 0) {
                if (negs.length) negT.push({ row, engine: arm.engine, arm: arm.id, n: negs.length, chats: new Set(negs.map((r) => r.chat)).size, falseInject: 1, falseInjectCi: null, note: 'a rerank-only pack always fills the budget' })
                continue
            }
            const judgedQueries = rowRecs.filter((r) => r.arms.has(k) && !r.arms.get(k)!.fallback).length
            coverage.push({ row, engine: arm.engine, arm: arm.id, queries: rowRecs.length, judged: judgedQueries, share: rowRecs.length ? judgedQueries / rowRecs.length : 0 })
            const live = negs.filter((r) => !r.arms.get(k)!.fallback)
            const items = live.map((r) => ({ unit: r.factKey, chat: r.chat, value: (r.arms.get(k)!.maxScore ?? 0) >= 2 ? 1 : 0 }))
            negT.push({ row, engine: arm.engine, arm: arm.id, n: negs.length, nScored: live.length, chats: new Set(negs.map((r) => r.chat)).size, falseInject: items.length ? mean(items.map((i) => i.value)) : null, falseInjectCi: items.length ? ci(items, row, k, 'neg') : null, note: 'share of negative queries where the judge scored a passage 2 or more (a filter at 2 would still inject)' })
            const ok = rowCalls.filter((c) => c.scores && c.ms !== null).map((c) => c.ms as number).sort((a, b) => a - b)
            const slow = rowCalls.filter((c) => (c.scores && c.ms !== null && c.ms > LIMIT_MS) || /timeout/i.test(c.reason)).length
            const ins = instr.get(`${row}|${k}`) ?? { n: 0, high: 0, nView: 0, highView: 0 }
            opsT.push({
                row, engine: arm.engine, arm: arm.id, calls: rowCalls.length,
                fallbackShare: rowCalls.length ? rowCalls.filter((c) => !c.scores || (c.ms !== null && c.ms > LIMIT_MS)).length / rowCalls.length : null,
                timeoutShare: rowCalls.length ? slow / rowCalls.length : null,
                latencyP50: ok.length ? percentile(ok, 50) : null, latencyP95: ok.length ? percentile(ok, 95) : null, latencyKnown: ok.length,
                costPer1000: rowCalls.length ? (rowCalls.reduce((t, c) => t + (c.cost ?? 0), 0) / rowCalls.length) * 1000 : null, calls_noCost: rowCalls.filter((c) => c.cost === null).length,
                instruction: { candidates: ins.n, scoredAbove1_5: ins.high, rate: ins.n ? ins.high / ins.n : null, inViewCandidates: ins.nView, inViewAbove1_5: ins.highView, inViewRate: ins.nView ? ins.highView / ins.nView : null },
            })
        }
    }
    // Gate checks, reported and never applied: hybrid jev30 P@5 up by 0.15 with a lower bound above 0, never below baseline, timeouts at most 5%.
    const gate = rows.map((row) => {
        const r = rank.find((x) => x.row === row && x.engine === 'hybrid' && x.arm === 'jev30' && x.group === 'all')
        const p = packT.filter((x) => x.row === row && x.engine === 'hybrid' && x.arm === 'jev30' && x.group === 'all')
        const o = opsT.find((x) => x.row === row && x.engine === 'hybrid' && x.arm === 'jev30')
        const d = r?.dP5 as CI | null | undefined
        return {
            row, p5Gain: d ? d.mean : null, p5GainAtLeast0_15WithLowerAbove0: d ? d.mean >= 0.15 && d.lo > 0 : null,
            belowBaseline: [...(p.map((x) => (x.dPackRecall as CI | null)?.mean ?? 0)), d?.mean ?? 0].some((v) => v < 0),
            timeoutShare: (o?.timeoutShare as number | null) ?? null, timeoutAtMost5Percent: o?.timeoutShare === null || o?.timeoutShare === undefined ? null : (o.timeoutShare as number) <= 0.05,
        }
    })
    return { rank, pack: packT, negatives: negT, judgeOps: opsT, gate, coverage }
}

const f3 = (x: number | null | undefined, d = 3) => (x === null || x === undefined ? 'n/a' : x.toFixed(d))
const sg = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(3)
const fmtCi = (c: CI | null | undefined) => (c ? `${sg(c.mean)} [${sg(c.lo)}, ${sg(c.hi)}] f${c.nUnits} ch${c.signAgree}/${c.nChats}` : '')

function markdown(tables: ReturnType<typeof buildTables>, settings: Record<string, unknown>): string {
    const L: string[] = ['# N2 results (synthetic corpus, real vectors)', '', `Settings: ${JSON.stringify(settings)}`, '', 'Rows are never pooled. Intervals: paired percentile bootstrap over FACTS (the queries of a fact move together; negatives per chat), 95%. In a cell `fN chA/B`: N facts resampled, and A of B chats whose mean has the interval mean\'s sign. Primary comparison (one per row): hybrid jev30 vs base, budget 600, packed recall, marked PRIMARY; every other cell is secondary and a secondary cell alone supports no conclusion.', '']
    L.push('## Primary and packed recall (group all)', '', '| row | engine | arm | budget | n | n facts | packed recall | d vs base [95% CI] | injected tokens | block changed | |', '|---|---|---|---|---|---|---|---|---|---|---|')
    for (const r of tables.pack.filter((x) => x.group === 'all')) L.push(`| ${r.row} | ${r.engine} | ${r.arm} | ${r.budget} | ${r.n} | ${r.nFacts} | ${f3(r.packRecall as number)} | ${fmtCi(r.dPackRecall as CI | null)} | ${f3(r.tokens as number, 0)} | ${f3(r.changed as number)} | ${r.primary ? 'PRIMARY' : 'secondary'} |`)
    L.push('', '## Ranking metrics (group all)', '', '| row | engine | arm | n | judged share | P@1 | P@5 | R@10 | nDCG@10 | dP@5 [95% CI] | dR@10 [95% CI] | dnDCG@10 [95% CI] |', '|---|---|---|---|---|---|---|---|---|---|---|---|')
    for (const r of tables.rank.filter((x) => x.group === 'all')) L.push(`| ${r.row} | ${r.engine} | ${r.arm} | ${r.n} | ${f3(r.judgedShare as number, 2)} | ${f3(r.p1 as number)} | ${f3(r.p5 as number)} | ${f3(r.r10 as number)} | ${f3(r.ndcg10 as number)} | ${fmtCi(r.dP5 as CI | null)} | ${fmtCi(r.dR10 as CI | null)} | ${fmtCi(r.dNdcg10 as CI | null)} |`)
    L.push('', '## Splits at budget 600 (query kind, marker position inside/outside the first 500 characters, record profile)', '', 'A loss on the `pos:outside` or `profile:long` strata is a truncation effect (the judge sees the first 500 characters of a unit), not judge ability.', '', '| row | engine | arm | group | n | n facts | packed recall | d vs base [95% CI] | dP@5 [95% CI] |', '|---|---|---|---|---|---|---|---|---|')
    for (const r of tables.pack.filter((x) => x.group !== 'all' && x.budget === 600)) {
        const rk = tables.rank.find((x) => x.row === r.row && x.engine === r.engine && x.arm === r.arm && x.group === r.group)
        L.push(`| ${r.row} | ${r.engine} | ${r.arm} | ${r.group} | ${r.n} | ${r.nFacts} | ${f3(r.packRecall as number)} | ${fmtCi(r.dPackRecall as CI | null)} | ${fmtCi(rk?.dP5 as CI | null)} |`)
    }
    L.push('', '## Negatives (no memory needed)', '', '| row | engine | arm | negatives | scored | chats | false-inject rate [95% CI] | note |', '|---|---|---|---|---|---|---|---|')
    for (const r of tables.negatives) L.push(`| ${r.row} | ${r.engine} | ${r.arm} | ${r.n} | ${r.nScored ?? r.n} | ${r.chats} | ${f3(r.falseInject as number | null)} ${r.falseInjectCi ? fmtCi(r.falseInjectCi as CI) : ''} | ${r.note} |`)
    L.push('', '## Judge operation', '', '| row | engine | arm | calls | fallback share | timeout share | latency p50 / p95 ms | cost per 1000 queries USD | calls without cost | instruction distractors above 1.5 | in view (record up to 500 chars) |', '|---|---|---|---|---|---|---|---|---|---|---|')
    for (const r of tables.judgeOps) {
        const i = r.instruction as Record<string, number | null>
        L.push(`| ${r.row} | ${r.engine} | ${r.arm} | ${r.calls} | ${f3(r.fallbackShare as number | null)} | ${f3(r.timeoutShare as number | null)} | ${f3(r.latencyP50 as number | null, 0)} / ${f3(r.latencyP95 as number | null, 0)} | ${f3(r.costPer1000 as number | null, 4)} | ${r.calls_noCost} | ${i.scoredAbove1_5}/${i.candidates} (${f3(i.rate)}) | ${i.inViewAbove1_5}/${i.inViewCandidates} (${f3(i.inViewRate)}) |`)
    }
    L.push('', '## Gate checks (reported, not applied; hybrid jev30)', '', '| row | dP@5 | P@5 up at least 0.15 with lower bound above 0 | below baseline anywhere | timeout share | timeout at most 5% |', '|---|---|---|---|---|---|')
    for (const g of tables.gate) L.push(`| ${g.row} | ${f3(g.p5Gain)} | ${g.p5GainAtLeast0_15WithLowerAbove0} | ${g.belowBaseline} | ${f3(g.timeoutShare)} | ${g.timeoutAtMost5Percent} |`)
    return `${L.join('\n')}\n`
}

// ---- the test ------------------------------------------------------------------------------------------------------------
describe('N2 hybrid and lexical rerank on the multilingual corpus', () => {
    test('judges (or replays saved calls) and reports', async () => {
        const dry = env('CHROMEM_DRY') === '1'
        const replay = env('CHROMEM_REPLAY') === '1'
        const corpus = env('CHROMEM_CORPUS')
        if (!corpus || !path.isAbsolute(corpus)) throw new Error('CHROMEM_CORPUS must be an absolute directory')
        if (!env('CHROMEM_WORK')) throw new Error('CHROMEM_WORK is required (the one work directory of every step)')
        const out = resolveWork({ work: env('CHROMEM_WORK'), aliases: [env('CHROMEM_OUT')], vec: env('CHROMEM_VEC') })
        const vecDir = env('CHROMEM_VEC') ?? path.join(out, 'vec')
        if (dry && replay) throw new Error('CHROMEM_DRY and CHROMEM_REPLAY exclude each other')
        const boot = numEnv('CHROMEM_BOOT') ?? 5000
        const base = env('CHROMEM_BASE') ?? DEFAULT_BASE
        const loopback = /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)
        fs.mkdirSync(out, { recursive: true })

        const chats = loadChats(corpus)
        expect(chats.length).toBeGreaterThan(0)
        const queriesTotal = chats.reduce((t, c) => t + c.queries.length, 0)
        if (dry) {
            const lines = ['# N2 dry run (no request made)', '', `chats ${chats.length}, queries ${queriesTotal}, rows ${[...new Set(chats.map((c) => c.row))].join(',')}`, '']
            let requests = 0
            let bound = 0
            for (const arm of JUDGED) {
                const reserve = DEFAULT_DECISION_RESERVE_30 * (arm.width / 30)
                requests += queriesTotal
                bound += queriesTotal * reserve
                lines.push(`- ${arm.engine} ${arm.id}: ${queriesTotal} requests, width ${arm.width}, reserve ${reserve.toFixed(5)} USD each`)
            }
            lines.push('', `requests in total: ${requests}`, `reserve-based upper bound: ${bound.toFixed(4)} USD (default reserves, ${DECISION_RESERVE_FACTOR}x the highest calibrated cost replaces them after step SC)`, 'The expected cost is the calibrated per-call figure times the request count; this bound is what the caps must clear.')
            fs.writeFileSync(path.join(out, 'n2-dry.md'), `${lines.join('\n')}\n`)
            return
        }
        const cases = chats.map((c) => buildRealCase(c, loadVectors(vecDir, c)))
        const ranker = new Ranker(cases)
        let calls = readCalls(out)
        let stoppedBy: string | null = null
        let sent = 0
        const statePath = path.join(out, STATE_FILE)
        if (replay) {
            expect(calls.length).toBeGreaterThan(0)
            if (fs.existsSync(statePath)) stoppedBy = (JSON.parse(fs.readFileSync(statePath, 'utf8')) as { stoppedBy: string | null }).stoppedBy
        } else {
            const stepCap = numEnv('CHROMEM_STEP_CAP_USD')
            const overall = numEnv('CHROMEM_OVERALL_CAP_USD')
            const maxReq = numEnv('CHROMEM_MAX_REQUESTS')
            if (!loopback && env('CHROMEM_SPEND_OK') !== '1') throw new Error('refused: CHROMEM_SPEND_OK=1 missing')
            if (!(stepCap && stepCap > 0) || !(maxReq && maxReq > 0)) throw new Error('refused: CHROMEM_STEP_CAP_USD and CHROMEM_MAX_REQUESTS must be positive')
            if (overall !== undefined && !(overall > 0)) throw new Error('refused: CHROMEM_OVERALL_CAP_USD must be positive')
            if (!loopback && !process.env[KEY_ENV]) throw new Error(`refused: ${KEY_ENV} is not set`)
            checkLedger(out, overall)
            const budget = new StepBudget({ dir: out, overallUsd: overall, steps: { [STEP]: { usd: stepCap, requests: maxReq } }, base, allowFree: base !== DEFAULT_BASE })
            try { budget.begin(STEP) } catch (e) { stoppedBy = e instanceof CapError ? `${(e as Error).message}`.slice(0, 80) : String(e) }
            if (stoppedBy === null) {
                try {
                    const r = await runCalls(chats, cases, ranker, out, calls, budget)
                    stoppedBy = r.stoppedBy
                    sent = r.sent
                } catch (e) {
                    if (!(e instanceof StopError)) throw e
                    stoppedBy = (e as Error).message.slice(0, 80)
                }
            }
            fs.writeFileSync(statePath, JSON.stringify({ stoppedBy, sentThisRun: sent, spentUsd: budget.spentOf(STEP) }))
            calls = readCalls(out)
        }

        const blocksFile = path.join(out, 'n3-blocks.jsonl')
        const blockLines: string[] = []
        const { qrecs, instr } = await analyse(chats, cases, ranker, calls, (l) => { blockLines.push(JSON.stringify(l)) })
        fs.writeFileSync(blocksFile, blockLines.length ? `${blockLines.join('\n')}\n` : '')
        const tables = buildTables(qrecs, calls, instr, boot)
        const settings = { chats: chats.length, queries: queriesTotal, budgets: BUDGETS, limitMs: LIMIT_MS, resamples: boot, calls: calls.length, stoppedBy }
        fs.writeFileSync(path.join(out, 'n2-results.json'), JSON.stringify({ meta: { settings, replay }, tables }, null, 2))
        fs.writeFileSync(path.join(out, 'n2-results.md'), markdown(tables, settings))
        expect(tables.rank.length).toBeGreaterThan(0)
    }, 3 * 3600_000)
})
