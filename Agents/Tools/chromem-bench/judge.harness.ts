// @vitest-environment node
// ChroMemory judge spike (#986), harness only. Do not run it directly: use the launcher, which owns the flags and the
// spend guard:   node Agents/Tools/chromem-bench/judge-run.mjs [--live --spend-ok --max-requests N ...]
// Offline legs (a loopback mock and a blocked *.invalid host) always run; the live leg needs the launcher's flags.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { contextTurns, priorMessages } from './context.mjs'
import { makeCorpus } from './dataset.mjs'
import { CANDIDATES, DECISION_URL, KEY_ENV, SpendGuard, answerShape, applyScores, buildRequest, burst, chargeOf, judge, judgeSender, legStop, parseAnswers, parseRetryAfter, probe, replayUnmatched, validateLeg } from './judge.mjs'
import { planLaunch } from './judge-full-run.mjs'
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
const LEGS = (process.env.JUDGE_LEGS ?? 'mock,slow,garbage,short,http500,blocked,blocked60').split(',').map((s) => s.trim()).filter(Boolean)
const LIVE = process.env.JUDGE_LIVE === '1'
const ENGINES: EngineName[] = ['lexical', 'hybrid']
const MODES = ['rerank', 'filter', 'top'] as const
const TOP_K = 5
const WIDE = 60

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

async function runLeg(name: string, cfg: { url: string, model: string, timeoutMs: number, mockGold: boolean, width?: number, ctx?: 'neutral' | 'lead1' }, guard: SpendGuard, chats: BenchChat[], limit: number | null) {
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
                const cand = order.slice(0, cfg.width ?? CANDIDATES)
                const extra = cfg.mockGold ? { 'x-bench-gold': cand.map((u) => (rel.has(u) ? '1' : '0')).join(',') } : {}
                const context = cfg.ctx ? contextTurns(chat, q, cfg.ctx) : []
                const res = await judge({ url: cfg.url, model: cfg.model, timeoutMs: cfg.timeoutMs, extraHeaders: extra, context }, guard, q.text, cand.map((u) => u.text))
                for (const mode of MODES) {
                    const applied = applyScores(order, res.scores, mode, MIN_SCORE, TOP_K)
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

// A dummy key: at least 24 characters, `sk-or-v1-` prefix, first 12 and last 16 characters distinct, so every scrub rule and
// every file scan below is exercised. It never leaves the process: the mock listens on loopback and paid hosts are stubbed.
const DUMMY_KEY = 'sk-or-v1-AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPp'
const NEEDLES = [DUMMY_KEY, DUMMY_KEY.slice(0, 12), DUMMY_KEY.slice(-16), 'sk-or-', 'abcdef123']
let savedKey: string | undefined
const useDummyKey = () => { savedKey = process.env[KEY_ENV]; process.env[KEY_ENV] = DUMMY_KEY }
const restoreKey = () => { if (savedKey === undefined) delete process.env[KEY_ENV]; else process.env[KEY_ENV] = savedKey }
const tmpDir = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `judge-${name}-`))
const HARNESS_ARGS = [path.join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'Agents/Tools/chromem-bench/vitest.chromem.config.ts', 'Agents/Tools/chromem-bench/judge-full.harness.ts']
// Runs judge-full.harness.ts as a child with a clean environment plus `env`.
function runFullHarness(env: Record<string, string>) {
    const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('JUDGE_') && k !== KEY_ENV)) as Record<string, string>
    return spawnSync(process.execPath, HARNESS_ARGS, { cwd: REPO_ROOT, env: { ...base, ...env }, encoding: 'utf8', timeout: 900_000 })
}
const okAnswers = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i + 1}`, { type: 'score', score: 1, confidence: 0.9 }]))
const fakeResponse = (status: number, body: string, headers: Record<string, string> = {}) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(headers), text: async () => body })

describe('judge helpers, loopback', () => {
    test('parse, apply and fallback identity', async () => {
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
    test('top keeps the first k candidates by score', () => {
        const order = ['a', 'b', 'c', 'd'] as never[]
        const scores = [0, 3, 2.5, 2.2]
        expect(applyScores(order, scores, 'top', 0, 2).inject).toEqual(['b', 'c'])
        expect(applyScores(order, scores, 'top', 0, 2).order).toEqual(['b', 'c', 'd', 'a'])
        expect(applyScores(order, scores, 'top', 0, 9).inject).toEqual(['b', 'c', 'd', 'a'])
        expect(applyScores(order, null, 'top', 0, 2).inject).toBe(order)
        expect(applyScores(order, null, 'top', 0, 2).order).toBe(order)
        expect(applyScores(['a', 'b', 'c'] as never[], [1, 1, 1], 'top', 0, 2).inject).toEqual(['a', 'b'])
        expect(applyScores(['a', 'b', 'c'] as never[], [1, 3], 'top', 0, 5).inject).toEqual(['b', 'a'])
    })
    test('request context is ordered and capped; without it the request is today\'s', () => {
        const turns = [{ role: 'assistant', text: 'A1' }, { role: 'user', text: 'U1' }, { role: 'assistant', text: 'A2' }]
        const withContext = buildRequest('m', 'newest', ['p'], turns)
        expect(withContext.state).toBe('Recent chat (oldest first):\nAssistant: A1\nUser: U1\nAssistant: A2\n\nNewest chat message:\nnewest\n\nEarlier chat passages:\n[1] p')
        const capped = buildRequest('m', 'q', ['p'], [{ role: 'user', text: 'a'.repeat(800) + 'b'.repeat(1200) }])
        expect(capped.state).toContain(`User: ${'b'.repeat(1200)}\n`)
        expect(capped.state).not.toContain('aaa')
        expect(capped.state.indexOf('Recent chat')).toBeLessThan(capped.state.indexOf('Newest chat message'))
        // Golden: the state a request without context has always had.
        const golden = 'Newest chat message:\nquery\n\nEarlier chat passages:\n[1] a\n[2] b'
        expect(buildRequest('m', 'query', ['a', 'b']).state).toBe(golden)
        expect(buildRequest('m', 'query', ['a', 'b'], []).state).toBe(golden)
        expect(JSON.stringify(buildRequest('m', 'query', ['a', 'b'], []))).toBe(JSON.stringify(buildRequest('m', 'query', ['a', 'b'])))
    })
    test('widths 60 and 90 send that many questions and parse that many answers', () => {
        for (const w of [60, 90]) {
            const texts = Array.from({ length: w }, (_, i) => `t${i + 1}`)
            const req = buildRequest('m', 'q', texts)
            expect(Object.keys(req.questions)).toEqual(Array.from({ length: w }, (_, i) => `p${i + 1}`))
            expect(req.state).toContain(`[${w}] t${w}`)
            expect(parseAnswers({ answers: okAnswers(w) }, w)).toHaveLength(w)
            expect(parseAnswers({ answers: okAnswers(w) }, w + 1)).toBeNull()
        }
    })
    test('answerShape counts each class', () => {
        const json = { answers: { p1: { type: 'score', score: 3 }, p2: { type: 'refusal' }, p3: { type: 'score', score: 9 }, p4: { type: 'noul', noul: 0.5 } } }
        expect(answerShape(json, 6)).toEqual({ valid: 1, refusal: 1, missing: 2, other: 2 })
        expect(answerShape(null, 2)).toEqual({ valid: 0, refusal: 0, missing: 2, other: 0 })
    })
    test('a leaking 429 is stored scrubbed and capped', async () => {
        useDummyKey()
        const mock = await startMock({ mode: 'leaky' })
        try {
            // Premise: the mock really straddles offsets 200 and 300 of the body and 40 of the header, and leaks the tail early.
            const raw = await fetch(mock.url, { method: 'POST', body: '{}' })
            const text = await raw.text()
            expect(text.length).toBeGreaterThanOrEqual(1000)
            const starts: number[] = []
            for (let i = text.indexOf(DUMMY_KEY); i >= 0; i = text.indexOf(DUMMY_KEY, i + 1)) starts.push(i)
            for (const offset of [200, 300]) expect(starts.some((s) => s < offset && s + DUMMY_KEY.length > offset)).toBe(true)
            const header = raw.headers.get('retry-after') ?? ''
            expect(header.indexOf(DUMMY_KEY)).toBeLessThan(40)
            expect(header.indexOf(DUMMY_KEY) + DUMMY_KEY.length).toBeGreaterThan(40)
            expect(text.indexOf(DUMMY_KEY.slice(-16))).toBeLessThan(70)
            const res = await judge({ url: mock.url, model: 'm', timeoutMs: 3000 }, new SpendGuard({}), 'q', ['a'])
            const stored = JSON.stringify(res)
            for (const needle of NEEDLES) expect(stored).not.toContain(needle)
            expect(res.errBody.length).toBeLessThanOrEqual(300)
            expect(res.retryAfter.length).toBeLessThanOrEqual(40)
            expect(res.errBody).toContain('[redacted]')
            expect(res.errKeys).toContain('[redacted]')
        } finally {
            await mock.close()
            restoreKey()
        }
    })
    test('a 429 records status, Retry-After, key names and sends one request', async () => {
        const cases: Array<{ body: string, errBody: string, errKeys: string[] }> = [
            { body: 'json', errBody: '{"error":{"code":429,"message":"rate limited"}}', errKeys: ['error', 'error.code', 'error.message'] },
            { body: 'not json', errBody: 'not json', errKeys: [] },
            { body: '', errBody: '', errKeys: [] },
        ]
        for (const c of cases) {
            const mock = await startMock({ mode: 'http429', retryAfter: '7', body: c.body })
            try {
                const res = await judge({ url: mock.url, model: 'm', timeoutMs: 3000 }, new SpendGuard({}), 'q', ['a'])
                expect(res.scores).toBeNull()
                expect(res.status).toBe(429)
                expect(res.retryAfter).toBe('7')
                expect(res.errBody).toBe(c.errBody)
                expect(res.errKeys).toEqual(c.errKeys)
                expect(mock.requests).toBe(1)
            } finally {
                await mock.close()
            }
        }
    })
    test('a refused answer set fails closed and is counted', async () => {
        const mock = await startMock({ mode: 'refuse-all' })
        try {
            const res = await judge({ url: mock.url, model: 'm', timeoutMs: 3000 }, new SpendGuard({}), 'q', ['a', 'b'])
            expect(res.scores).toBeNull()
            expect(res.reason).toBe('unparseable')
            expect(res.status).toBe(200)
            expect(res.answers).toEqual({ valid: 0, refusal: 2, missing: 0, other: 0 })
        } finally {
            await mock.close()
        }
    })
    test('the mock limit mode refuses more questions than its limit', async () => {
        const mock = await startMock({ mode: 'limit:3' })
        try {
            const cfg = { url: mock.url, model: 'm', timeoutMs: 3000 }
            expect((await judge(cfg, new SpendGuard({}), 'q', ['a', 'b', 'c'])).status).toBe(200)
            const over = await judge(cfg, new SpendGuard({}), 'q', ['a', 'b', 'c', 'd'])
            expect(over.status).toBe(400)
            expect(over.scores).toBeNull()
        } finally {
            await mock.close()
        }
    })
    test('burst honours the request cap, whole waves and the stop rule', async () => {
        const run = async (mode: string, steps: number[][], cap: number, delayMs = 20) => {
            const mock = await startMock({ mode, delayMs })
            try {
                const state = { usd: 0, maxUsd: 1 }
                const send = judgeSender({ url: mock.url, model: 'm', timeoutMs: 3000 }, new SpendGuard({}), 'q', ['a', 'b'])
                // A loop that ignores its cap would spin through empty waves: fail it instead of hanging the run.
                let waves = 0
                const done = await burst(steps, cap, send, (rs: unknown[]) => { if (++waves > 10) throw new Error('burst ran past its cap'); return legStop(state, ...rs) })
                return { done, requests: mock.requests, maxInFlight: mock.maxInFlight }
            } finally {
                await mock.close()
            }
        }
        const capped = await run('ok', [[4, 5]], 7, 40)
        expect(capped.done.sent).toBe(7)
        expect(capped.requests).toBe(7)
        expect(capped.maxInFlight).toBeLessThanOrEqual(4)
        expect(capped.maxInFlight).toBeGreaterThan(1)
        const limited = await run('ok-then-429:5', [[4, 3]], 100)
        expect(limited.done.rows).toHaveLength(8)
        expect(Math.max(...limited.done.rows.map((r: { wave: number }) => r.wave))).toBe(1)
        expect(limited.done.rows.filter((r: { res: { status: number } }) => r.res.status === 429)).toHaveLength(3)
        expect(limited.requests).toBe(8)
        const endless = await run('ok', [[1, 1_000_000_000]], 3)
        expect(endless.done.sent).toBe(3)
        expect(endless.requests).toBe(3)
        // A reply without a status (a guard refusal) still counts as sent.
        let calls = 0
        const refusing = async () => { calls++; return { scores: null, reason: 'guard: refused', ms: 0 } }
        await burst([[1, 50]], 3, refusing, () => false)
        expect(calls).toBe(3)
    })
    test('legStop accounts the whole wave and the unreported 2xx charge', async () => {
        expect(chargeOf({ status: 200, cost: 0.02 })).toBe(0.02)
        expect(chargeOf({ status: 200, cost: null })).toBe(0.001)
        expect(chargeOf({ status: 200, cost: Number.NaN })).toBe(0.001)
        expect(chargeOf({ status: 429, cost: null })).toBe(0)
        expect(chargeOf({ status: 500 })).toBe(0)
        expect(chargeOf({ scores: null, reason: 'guard: x' })).toBe(0)
        const wave = { usd: 0, maxUsd: 0.03 }
        expect(legStop(wave, { status: 200, cost: 0.02 }, { status: 200, cost: 0.02 })).toBe(true)
        expect(wave.usd).toBeCloseTo(0.04)
        expect(legStop({ usd: 0, maxUsd: 0.03 }, { status: 200, cost: 0.02 })).toBe(false)
        expect(legStop({ usd: 0.0995, maxUsd: 0.1 }, { status: 200, cost: null })).toBe(true)
        for (const status of [401, 402, 403, 429]) expect(legStop({ usd: 0, maxUsd: 1 }, { status })).toBe(true)
        for (const status of [200, 400, 500]) expect(legStop({ usd: 0, maxUsd: 1 }, { status, cost: 0 })).toBe(false)
        // The same dollar cap ends the burst loop and the probe loop after two requests of 0.02.
        const mock = await startMock({ cost: 0.02 })
        try {
            const cfg = { url: mock.url, model: 'm', timeoutMs: 3000 }
            const inBurst = { usd: 0, maxUsd: 0.03 }
            await burst([[1, 5]], 100, judgeSender(cfg, new SpendGuard({}), 'q', ['a']), (rs: unknown[]) => legStop(inBurst, ...rs))
            expect(mock.requests).toBe(2)
            const inProbe = { usd: 0, maxUsd: 0.03 }
            const rows = await probe([1, 2, 3, 4, 5], () => judge(cfg, new SpendGuard({}), 'q', ['a']), (rs: unknown[]) => legStop(inProbe, ...rs))
            expect(rows).toHaveLength(2)
            expect(mock.requests).toBe(4)
        } finally {
            await mock.close()
        }
    })
    test('parseRetryAfter accepts a plain 0..30 second count only', () => {
        expect([parseRetryAfter('7'), parseRetryAfter('0'), parseRetryAfter('30'), parseRetryAfter(' 12 ')]).toEqual([7, 0, 30, 12])
        for (const bad of ['31', '-5', '1e3', 'Wed, 21 Oct 2026 07:28:00 GMT', '', '1.5', 'soon', '100', null, undefined]) expect(parseRetryAfter(bad as never)).toBeNull()
    })
    test('replayUnmatched counts missing keys and calls of another width', () => {
        const call = (qid: string, extra: object = {}) => ({ chat: 0, qid, engine: 'lexical', scores: Array.from({ length: 30 }, () => 1), ...extra })
        const keys = ['0|q1|lexical', '0|q2|lexical']
        const calls = [call('q1'), call('q2')]
        expect(replayUnmatched(calls, keys, 30)).toBe(0)
        expect(replayUnmatched(calls, keys, 60)).toBeGreaterThan(0)
        expect(replayUnmatched([calls[0]], keys, 30)).toBeGreaterThan(0)
        const wide = [call('q1', { width: 60, scores: Array.from({ length: 60 }, () => 1) }), call('q2', { width: 60, scores: Array.from({ length: 60 }, () => 1) })]
        expect(replayUnmatched(wide, keys, 60)).toBe(0)
        expect(replayUnmatched(wide, keys, 30)).toBeGreaterThan(0)
        // A failed call has no width to compare, so it is not a mismatch.
        expect(replayUnmatched([call('q1', { scores: null }), call('q2')], keys, 30)).toBe(0)
    })
    test('contextTurns is deterministic, ordered, and names a fact only in lead1', () => {
        const chats = makeCorpus({ chats: 2, records: 150, facts: 6 }) as BenchChat[]
        const before = JSON.stringify(makeCorpus({ chats: 2, records: 150, facts: 6 }))
        for (const chat of chats) for (const q of chat.queries.slice(0, 6)) {
            const fact = chat.facts[q.fact] as { tok: string, actor: string }
            for (const cond of ['neutral', 'lead1'] as const) {
                const t = contextTurns(chat, q, cond)
                expect(t.map((m: { role: string }) => m.role)).toEqual(['assistant', 'user', 'assistant'])
                expect(contextTurns(chat, q, cond)).toEqual(t)
                expect(t[1].text).toBe(priorMessages(chat, q, cond)[1])
                for (const m of [t[0], t[2]]) expect(m.text).not.toContain(fact.tok)
                expect(t[1].text.includes(fact.tok)).toBe(cond === 'lead1')
            }
            const [a, b] = priorMessages(chat, q, 'neutral')
            for (const m of contextTurns(chat, q, 'neutral')) if (m.role === 'assistant') for (const s of m.text.split(/(?<=\.)\s+/)) {
                expect(a.includes(s) || b.includes(s)).toBe(false)
            }
        }
        expect(() => contextTurns(chats[0], chats[0].queries[0], 'lead2')).toThrow()
        expect(JSON.stringify(makeCorpus({ chats: 2, records: 150, facts: 6 }))).toBe(before)
    })

    describe('launcher plan', () => {
        const OUT = path.join(os.tmpdir(), 'judge-plan-out')
        const KEYED = { [KEY_ENV]: DUMMY_KEY, PATH: 'p' } as Record<string, string>
        const CAPS: Record<string, number> = { full: 100, probe: 10, burst: 60 }
        const liveArgs = (mode: string, cap = CAPS[mode]) => ['--live', '--spend-ok', '--max-requests', String(cap), '--max-usd', '0.05', '--model', 'm/x', '--mode', mode, '--out', OUT]
        const problems = (args: string[], env: Record<string, string> = KEYED) => planLaunch(args, env).problems
        const without = (args: string[], flag: string, withValue: boolean) => { const i = args.indexOf(flag); return args.filter((_, j) => j !== i && !(withValue && j === i + 1)) }

        test('a valid live leg of each mode passes and loses to each missing requirement', () => {
            for (const mode of ['full', 'probe', 'burst']) {
                expect(problems(liveArgs(mode))).toEqual([])
                for (const [flag, withValue] of [['--spend-ok', false], ['--max-requests', true], ['--max-usd', true], ['--model', true]] as const) expect(problems(without(liveArgs(mode), flag, withValue)).length).toBeGreaterThan(0)
                expect(problems(liveArgs(mode), { PATH: 'p' }).length).toBeGreaterThan(0)
            }
        })
        test('inherited JUDGE_* settings and the key do not reach a dry run or a replay', () => {
            const inherited = { JUDGE_FULL_LIVE: '1', JUDGE_SPEND_OK: '1', JUDGE_MAX_REQUESTS: '99', JUDGE_URL: 'https://x.invalid', JUDGE_MODEL: 'm', JUDGE_REPLAY: 'r', JUDGE_THRESHOLDS: '9', ...KEYED }
            const dry = planLaunch(['--out', OUT], inherited)
            expect(dry.problems).toEqual([])
            expect(Object.keys(dry.env).filter((k) => k.startsWith('JUDGE_'))).toEqual(['JUDGE_OUT'])
            expect(dry.env[KEY_ENV]).toBeUndefined()
            expect(dry.env.PATH).toBe('p')
            expect(planLaunch(['--out', OUT, '--replay', path.join(OUT, 'r')], KEYED).env[KEY_ENV]).toBeUndefined()
            const live = planLaunch(liveArgs('full'), inherited)
            expect(live.env[KEY_ENV]).toBe(DUMMY_KEY)
            expect(live.env.JUDGE_MAX_REQUESTS).toBe('100')
            expect(live.env.JUDGE_REPLAY).toBeUndefined()
        })
        test('ceilings, steps, widths and top-k values are refused', () => {
            expect(problems(liveArgs('burst', 61)).length).toBeGreaterThan(0)
            expect(problems(liveArgs('probe', 17)).length).toBeGreaterThan(0)
            expect(problems(liveArgs('full', 1001)).length).toBeGreaterThan(0)
            expect(problems(liveArgs('full', 1000))).toEqual([])
            for (const usd of ['1.01', '0', '-1', 'abc']) expect(problems(liveArgs('full').map((a) => (a === '0.05' ? usd : a))).length).toBeGreaterThan(0)
            for (const steps of ['17x1', '0x1', '1x0', 'NaNx2', '31x2', '16x4', '1x', 'x2', 'abc', '']) expect(problems([...liveArgs('burst'), '--burst-steps', steps]).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('burst'), '--burst-steps', '16x3,4x2'])).toEqual([])
            for (const w of ['0', '91', '1.5', 'abc', '']) {
                expect(problems([...liveArgs('full'), '--width', w]).length).toBeGreaterThan(0)
                expect(problems([...liveArgs('probe'), '--probe-widths', `30,${w}`]).length).toBeGreaterThan(0)
            }
            expect(problems([...liveArgs('full'), '--width', '60'])).toEqual([])
            expect(problems([...liveArgs('probe'), '--probe-per-width', '3']).length).toBeGreaterThan(0)
            for (const k of ['NaN', '1.5', '0', '5,,8', 'a', '-3', '91']) expect(problems([...liveArgs('full'), '--topk', k]).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('full'), '--topk', '5,8,12'])).toEqual([])
            expect(problems([...liveArgs('full'), '--context', 'lead2']).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('full'), '--context', 'lead1'])).toEqual([])
            expect(problems([...liveArgs('full'), '--mock-mode', 'ok']).length).toBeGreaterThan(0)
            expect(problems(['--out', OUT, '--mode', 'sideways']).length).toBeGreaterThan(0)
            expect(problems(['--out', OUT, '--nonsense']).length).toBeGreaterThan(0)
        })
        test('output, replay and compare directories must differ and fit the mode', () => {
            const dir = path.join(OUT, 'same')
            expect(problems(['--out', dir, '--replay', dir]).length).toBeGreaterThan(0)
            expect(problems(['--out', dir, '--replay', path.join(OUT, 'r'), '--compare', dir]).length).toBeGreaterThan(0)
            expect(problems(['--out', dir, '--replay', path.join(OUT, 'r'), '--compare', path.join(OUT, 'c')])).toEqual([])
            expect(problems(['--out', dir, '--compare', path.join(OUT, 'c')]).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('full'), '--replay', path.join(OUT, 'r')]).length).toBeGreaterThan(0)
            expect(problems(['--out', dir, '--replay', path.join(OUT, 'r'), '--mode', 'probe']).length).toBeGreaterThan(0)
        })
        test('a flag is never taken as another flag\'s value, and urls are checked', () => {
            expect(problems(['--live', '--spend-ok', '--max-requests', '100', '--max-usd', '0.05', '--model', '--out', OUT]).length).toBeGreaterThan(0)
            expect(problems(['--out', '--live']).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('full'), '--url', 'https://u:p@openrouter.ai/api/alpha/decisions']).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('full'), '--url', 'http://openrouter.ai/api/alpha/decisions']).length).toBeGreaterThan(0)
            expect(problems([...liveArgs('full'), '--url', 'https://openrouter.ai/api/alpha/decisions'])).toEqual([])
            expect(validateLeg({ mode: 'full', live: false, url: 'https://u@judge.invalid/x' }).length).toBeGreaterThan(0)
        })
    })

    describe('end to end, nested harness', () => {
        test('no output file of a leaking 429 holds the key, its head or tail', () => {
            for (const mode of ['full', 'probe', 'burst']) {
                const dir = tmpDir(`t14-${mode}`)
                try {
                    const r = runFullHarness({ [KEY_ENV]: DUMMY_KEY, JUDGE_MOCK_MODE: 'leaky', JUDGE_MODE: mode, JUDGE_OUT: dir, JUDGE_QUERIES_PER_CHAT: '1', CHROMEM_CHATS: '1', CHROMEM_RECORDS: '150', CHROMEM_FACTS: '6' })
                    expect(r.status, `${mode}: ${(r.stdout ?? '').slice(-600)}${(r.stderr ?? '').slice(-600)}`.split(DUMMY_KEY).join('[key]')).toBe(0)
                    const files = fs.readdirSync(dir)
                    expect(files).toContain('judge-full.json')
                    expect(files).toContain('judge-full.md')
                    expect(files).toContain(mode === 'full' ? 'calls.jsonl' : `${mode}.jsonl`)
                    const rows = fs.readFileSync(path.join(dir, mode === 'full' ? 'calls.jsonl' : `${mode}.jsonl`), 'utf8')
                    // Premise: the 429 reached the stored rows, so a leak would have had somewhere to go.
                    expect(rows).toMatch(/429/)
                    for (const file of files) {
                        const text = fs.readFileSync(path.join(dir, file), 'utf8')
                        for (const needle of NEEDLES) expect(text.includes(needle), `${mode}/${file} holds a needle`).toBe(false)
                    }
                } finally {
                    fs.rmSync(dir, { recursive: true, force: true })
                }
            }
        }, 1_800_000)
        test('the harness refuses an over-ceiling leg itself, before any output', () => {
            const dir = path.join(tmpDir('t17'), 'out')
            try {
                const r = runFullHarness({ [KEY_ENV]: DUMMY_KEY, JUDGE_FULL_LIVE: '1', JUDGE_SPEND_OK: '1', JUDGE_MAX_REQUESTS: '61', JUDGE_MAX_USD: '0.5', JUDGE_MODEL: 'm/x', JUDGE_URL: 'https://judge.invalid/api/alpha/decisions', JUDGE_MODE: 'burst', JUDGE_OUT: dir })
                expect(r.status).not.toBe(0)
                expect(`${r.stdout}${r.stderr}`).toContain('ceiling')
                expect(fs.existsSync(path.join(dir, 'burst.jsonl'))).toBe(false)
            } finally {
                fs.rmSync(path.dirname(dir), { recursive: true, force: true })
            }
        }, 600_000)
    })
})

describe('judge helpers, paid-URL seam', () => {
    // The paid URL is never contacted: global fetch throws, and only an injected fetchImpl may answer.
    beforeEach(() => { useDummyKey(); vi.stubGlobal('fetch', () => { throw new Error('network stub: no request may leave this test') }) })
    afterEach(() => { vi.unstubAllGlobals(); restoreKey() })
    const ok = () => fakeResponse(200, JSON.stringify({ answers: okAnswers(1), usage: { cost: 0.001 } }))

    test('the request cap holds before the response, under concurrency', async () => {
        const seen: unknown[] = []
        const fake = async (u: string) => { seen.push(u); await new Promise((r) => setTimeout(r, 10)); return ok() }
        const guard = new SpendGuard({ spendOk: true, maxRequests: 3 })
        const cfg = { url: DECISION_URL, model: 'm', timeoutMs: 1000, fetchImpl: fake }
        const results = await Promise.all(Array.from({ length: 8 }, () => judge(cfg, guard, 'q', ['a'])))
        expect(seen).toHaveLength(3)
        expect(results.filter((r) => /cap reached/.test(r.reason))).toHaveLength(5)
        expect(guard.used).toBe(3)
    })
    test('a follow-up after a 429 goes through the same guard', async () => {
        const run = async (maxRequests: number) => {
            const seen: unknown[] = []
            const fake = async (u: string) => { seen.push(u); return fakeResponse(429, '{"error":{"code":429}}', { 'retry-after': '0' }) }
            const guard = new SpendGuard({ spendOk: true, maxRequests })
            const send = judgeSender({ url: DECISION_URL, model: 'm', timeoutMs: 1000, fetchImpl: fake }, guard, 'q', ['a'])
            const state = { usd: 0, maxUsd: 1 }
            const done = await burst([[1, 1]], 1, send, (rs: unknown[]) => legStop(state, ...rs), { followUp: true })
            return { seen, rows: done.rows }
        }
        const two = await run(2)
        expect(two.seen).toHaveLength(2)
        expect(two.rows.map((r: { followUp: boolean }) => r.followUp)).toEqual([false, true])
        const one = await run(1)
        expect(one.seen).toHaveLength(1)
        expect(one.rows).toHaveLength(2)
        expect(one.rows[1].res.reason).toMatch(/^guard: .*cap reached/)
    })
    test('the fetch init is a POST that refuses redirects, with a timeout, and the key only for the paid host', async () => {
        const inits: Array<{ url: string, init: Record<string, unknown> }> = []
        const fake = async (url: string, init: Record<string, unknown>) => { inits.push({ url, init }); return ok() }
        await judge({ url: DECISION_URL, model: 'm', timeoutMs: 1000, fetchImpl: fake, context: [{ role: 'user', text: 'earlier' }] }, new SpendGuard({ spendOk: true, maxRequests: 1 }), 'q', ['a'])
        await judge({ url: 'https://judge.invalid/api/alpha/decisions', model: 'm', timeoutMs: 1000, fetchImpl: fake }, new SpendGuard({}), 'q', ['a'])
        expect(inits).toHaveLength(2)
        const [paid, free] = inits
        for (const { init } of inits) {
            expect(init.method).toBe('POST')
            expect(init.redirect).toBe('error')
            expect(init.signal).toBeInstanceOf(AbortSignal)
        }
        expect((paid.init.headers as Record<string, string>).authorization).toBe(`Bearer ${DUMMY_KEY}`)
        expect(JSON.parse(paid.init.body as string).state).toContain('Recent chat (oldest first):\nUser: earlier')
        expect((free.init.headers as Record<string, string>).authorization).toBeUndefined()
        expect(JSON.parse(free.init.body as string).state.startsWith('Newest chat message:')).toBe(true)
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
            if (leg === 'blocked60') {
                legs.push(await runLeg('blocked-invalid-host-w60', { url: 'https://judge.invalid/api/alpha/decisions', model: 'none', timeoutMs: TIMEOUT_MS, mockGold: false, width: WIDE, ctx: 'lead1' }, new SpendGuard({}), chats, 6))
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
        for (const blocked of legs.filter((l) => l.name.startsWith('blocked-invalid-host'))) for (const a of Object.values(blocked.results)) { expect(a.okRate).toBe(0); expect(a.dP5).toBe(0); expect(a.tokensChange).toBe(0) }
    }, 900_000)
})
