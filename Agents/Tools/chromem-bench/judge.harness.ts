// @vitest-environment node
// ChroMemory judge spike (#986), harness only. Do not run it directly: use the launcher, which owns the flags and the
// spend guard:   node Agents/Tools/chromem-bench/judge-run.mjs [--live --spend-ok --max-requests N ...]
// Offline legs (a loopback mock and a blocked *.invalid host) always run; the live leg needs the launcher's flags.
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
const num = (k: string, d: number): number => {
    const v = Number(process.env[k])
    return Number.isFinite(v) && v > 0 ? v : d
}
const CHATS = num('CHROMEM_CHATS', 3)
const RECORDS = num('CHROMEM_RECORDS', 600)
const FACTS = num('CHROMEM_FACTS', 24)
const BUDGET = num('CHROMEM_BUDGET', 2400)
const TIMEOUT_MS = num('JUDGE_TIMEOUT_MS', 800)
const MOCK_DELAY_MS = num('JUDGE_MOCK_DELAY_MS', 150)
const ACCURACY = Math.min(1, num('JUDGE_ACCURACY', 0.9))
const MIN_SCORE = num('JUDGE_MIN_SCORE', 1.5)
const LEGS = (process.env.JUDGE_LEGS ?? 'mock,slow,garbage,short,http500,blocked').split(',').map((s) => s.trim()).filter(Boolean)
const LIVE = process.env.JUDGE_LIVE === '1'
const ENGINES: EngineName[] = ['lexical', 'hybrid']
const MODES = ['rerank', 'filter'] as const

function outDir(): string {
    const dir = path.resolve(process.env.JUDGE_OUT ?? path.join(os.tmpdir(), 'chromem-judge-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('JUDGE_OUT must be outside the repository')
    return dir
}

interface Row { cost: number | null, kind: string, base: QueryScore, judged: QueryScore, ms: number, ok: boolean, identical: boolean, reason: string }
const agg = (rows: Row[]) => {
    const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
    const d = (f: (s: QueryScore) => number) => mean(rows.map((r) => f(r.judged) - f(r.base)))
    const tokBase = mean(rows.map((r) => r.base.packTokens))
    return {
        n: rows.length,
        okRate: rows.filter((r) => r.ok).length / Math.max(1, rows.length),
        fallbackIdentical: rows.filter((r) => !r.ok).every((r) => r.identical),
        dP1: d((s) => s.p1), dP5: d((s) => s.p5), dR10: d((s) => s.r10), dR30: d((s) => s.r30), dPackRecall: d((s) => s.packRecall),
        tokensBase: tokBase, tokensJudged: mean(rows.map((r) => r.judged.packTokens)),
        tokensChange: tokBase ? mean(rows.map((r) => r.judged.packTokens)) / tokBase - 1 : 0,
        costUsd: rows.reduce((t, r) => t + (r.cost ?? 0), 0),
        addedP50: percentile(ms, 50), addedP95: percentile(ms, 95),
        reasons: [...new Set(rows.filter((r) => !r.ok).map((r) => r.reason.slice(0, 60)))].slice(0, 3),
    }
}

async function runLeg(name: string, cfg: { url: string, model: string, timeoutMs: number, mockGold: boolean }, guard: SpendGuard, chats: BenchChat[], limit: number | null) {
    const out: Record<string, ReturnType<typeof agg>> = {}
    const rowsBy = new Map<string, Row[]>()
    for (const chat of chats) {
        const c = buildCase(chat)
        const qs = limit ? chat.queries.slice(0, limit) : chat.queries
        for (const q of qs) {
            const rel = relevantUnits(c, q)
            for (const engine of ENGINES) {
                const ranked = rankQuery(c, q.text, engine)
                const order = ranked.order
                const baseScore = scoreOrder(order, rel, await packOrder(c, order, BUDGET))
                const cand = order.slice(0, CANDIDATES)
                const extra = cfg.mockGold ? { 'x-bench-gold': cand.map((u) => (rel.has(u) ? '1' : '0')).join(',') } : {}
                const res = await judge({ url: cfg.url, model: cfg.model, timeoutMs: cfg.timeoutMs, extraHeaders: extra }, guard, q.text, cand.map((u) => u.text))
                for (const mode of MODES) {
                    const applied = applyScores(order, res.scores, mode, MIN_SCORE)
                    const packed = await packOrder(c, applied.inject, BUDGET)
                    const judged = scoreOrder(applied.order, rel, packed)
                    const basePacked = await packOrder(c, order, BUDGET)
                    const identical = res.scores ? false : applied.order === order && applied.inject === order && packed.picks.length === basePacked.picks.length && packed.picks.every((u, i) => u === basePacked.picks[i])
                    for (const kind of [q.kind, 'all']) {
                        const key = `${engine}|${mode}|${kind}`
                        if (!rowsBy.has(key)) rowsBy.set(key, [])
                        rowsBy.get(key)!.push({ kind: q.kind, base: baseScore, judged, cost: res.cost ?? null, ms: res.ms, ok: res.scores !== null, identical, reason: res.reason })
                    }
                }
            }
        }
    }
    for (const [k, v] of rowsBy) out[k] = agg(v)
    return { name, results: out }
}

describe('judge helpers', () => {
    test('parse, apply and fallback identity', async () => {
        const { parseAnswers, buildRequest } = await import('./judge.mjs')
        const s = (v: number) => ({ type: 'score', score: v, confidence: 0.9 })
        expect(parseAnswers({ answers: { p1: s(3), p2: s(0.4), p3: s(1.84) } }, 3)).toEqual([3, 0.4, 1.84])
        expect(parseAnswers({ answers: { p1: s(3), p2: s(0) } }, 3)).toBeNull()
        expect(parseAnswers({ answers: { p1: s(3), p2: { type: 'refusal' }, p3: s(1) } }, 3)).toBeNull()
        expect(parseAnswers({ answers: { p1: s(3), p2: s(4), p3: s(1) } }, 3)).toBeNull()
        expect(parseAnswers({ answers: { p1: s(3), p2: { type: 'noul', noul: 0.5 }, p3: s(1) } }, 3)).toBeNull()
        expect(parseAnswers(null, 3)).toBeNull()
        const req = buildRequest('m', 'query', ['a', 'b'])
        expect(Object.keys(req.questions)).toEqual(['p1', 'p2'])
        expect(req.questions.p1.type).toBe('score')
        expect(req.questions.p1.criteria).toHaveLength(4)
        expect(req.state).toContain('[2] b')
        const order = ['a', 'b', 'c', 'd'] as never[]
        expect(applyScores(order, null, 'filter').order).toBe(order)
        expect(applyScores(order, [0, 3, 2], 'rerank').order).toEqual(['b', 'c', 'a', 'd'])
        expect(applyScores(order, [0, 3, 2], 'filter', 2).inject).toEqual(['b', 'c'])
    })
    test('guard refuses a paid host without the flag, cap or key', () => {
        expect(() => new SpendGuard({}).take(DECISION_URL)).toThrow(/spend-ok/)
        expect(() => new SpendGuard({ spendOk: true }).take(DECISION_URL)).toThrow(/max-requests/)
        expect(() => new SpendGuard({}).take('https://judge.invalid/api/alpha/decisions')).not.toThrow()
        expect(() => new SpendGuard({}).take('http://127.0.0.1:1/api/alpha/decisions')).not.toThrow()
        expect(() => new SpendGuard({ spendOk: true, maxRequests: 5 }).take('https://openrouter.ai.evil.example/api/alpha/decisions')).toThrow(/not openrouter/)
        expect(() => new SpendGuard({ spendOk: true, maxRequests: 5 }).take('https://app.risuai.xyz/api/alpha/decisions')).toThrow(/refusing/)
        expect(() => new SpendGuard({ spendOk: true, maxRequests: 5 }).take('http://openrouter.ai/api/alpha/decisions')).toThrow(/https/)
        expect(() => new SpendGuard({ spendOk: true, maxRequests: 5 }).take('https://openrouter.ai/api/v1/chat/completions')).toThrow(/path/)
    })
})

describe('chromem judge spike', () => {
    test('runs the offline legs and, if enabled, the live leg', async () => {
        const chats = makeCorpus({ chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        const legs: Array<Awaited<ReturnType<typeof runLeg>>> = []
        for (const leg of LEGS) {
            if (leg === 'blocked') {
                legs.push(await runLeg('blocked-invalid-host', { url: 'https://judge.invalid/api/alpha/decisions', model: 'none', timeoutMs: TIMEOUT_MS, mockGold: false }, new SpendGuard({}), chats, 6))
                continue
            }
            const mock = await startMock({ mode: leg === 'mock' ? 'ok' : (leg as never), delayMs: MOCK_DELAY_MS, accuracy: ACCURACY, slowMs: TIMEOUT_MS + 500 })
            try {
                legs.push(await runLeg(`mock-${leg}`, { url: mock.url, model: 'mock', timeoutMs: TIMEOUT_MS, mockGold: true }, new SpendGuard({}), chats, leg === 'mock' ? null : 6))
            } finally {
                await mock.close()
            }
        }
        let live: Awaited<ReturnType<typeof runLeg>> | { skipped: string } = { skipped: 'dry run: --live not given' }
        let requestsUsed = 0
        if (LIVE) {
            const guard = new SpendGuard({ spendOk: process.env.JUDGE_SPEND_OK === '1', maxRequests: Number(process.env.JUDGE_MAX_REQUESTS) })
            if (!process.env[KEY_ENV]) live = { skipped: `${KEY_ENV} is not set` }
            else if (!process.env.JUDGE_MODEL) live = { skipped: 'no --model given' }
            else {
                live = await runLeg('live', { url: process.env.JUDGE_URL ?? DECISION_URL, model: process.env.JUDGE_MODEL, timeoutMs: TIMEOUT_MS, mockGold: false }, guard, chats.slice(0, 1), num('JUDGE_LIVE_QUERIES', 9))
                requestsUsed = guard.used
            }
        }
        const report = {
            issue: 986,
            generatedAt: new Date().toISOString(),
            note: 'Synthetic data only. Mock legs assume a judge accuracy and prove plumbing and fallback, not model quality. Latency is best-case lower bound on this hardware.',
            hardware: { cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length, ramGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10, node: process.version, platform: `${os.platform()} ${os.release()}` },
            settings: { chats: CHATS, records: RECORDS, facts: FACTS, budget: BUDGET, candidates: CANDIDATES, timeoutMs: TIMEOUT_MS, mockDelayMs: MOCK_DELAY_MS, mockAccuracy: ACCURACY, minScore: MIN_SCORE },
            requestsUsed,
            legs,
            live,
        }
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'judge.json'), JSON.stringify(report, null, 2))
        const f = (x: number, d = 3) => x.toFixed(d)
        const lines = ['| leg | engine | mode | kind | n | ok | fallback identical | dP@1 | dP@5 | dR@10 | dR@30 | dPackRecall | tokens | tokens chg | +ms p50 | +ms p95 |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
        const allLegs = 'results' in live ? [...legs, live] : legs
        for (const l of allLegs) for (const [k, a] of Object.entries(l.results)) { const [e, m, kind] = k.split('|'); if (kind !== 'all') continue; lines.push(`| ${l.name} | ${e} | ${m} | ${kind} | ${a.n} | ${f(a.okRate, 2)} | ${a.fallbackIdentical} | ${f(a.dP1)} | ${f(a.dP5)} | ${f(a.dR10)} | ${f(a.dR30)} | ${f(a.dPackRecall)} | ${f(a.tokensBase, 0)} -> ${f(a.tokensJudged, 0)} | ${f(a.tokensChange * 100, 1)}% | ${f(a.addedP50, 1)} | ${f(a.addedP95, 1)} |`) }
        fs.writeFileSync(path.join(dir, 'judge.md'), lines.join('\n') + '\n')
        // Fallback legs must change nothing.
        for (const l of legs) if (l.name !== 'mock-mock') for (const a of Object.values(l.results)) { expect(a.okRate).toBe(0); expect(a.fallbackIdentical).toBe(true) }
        const blocked = legs.find((l) => l.name === 'blocked-invalid-host')
        if (blocked) for (const a of Object.values(blocked.results)) { expect(a.okRate).toBe(0); expect(a.dP5).toBe(0); expect(a.tokensChange).toBe(0) }
    }, 900_000)
})
