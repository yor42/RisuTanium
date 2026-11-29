// @vitest-environment node
// ChroMemory candidate-generator measurement (#1002). CI skips this file; run it by hand, one file at a time:
//   $env:CHROMEM_OUT = "<dir under the temp folder>"          (default: <temp>\chromem-cand-out; refuses a path inside the repo)
//   $env:CHROMEM_CHATS=3; $env:CHROMEM_RECORDS=600; $env:CHROMEM_FACTS=24; $env:CHROMEM_LANGS='en,ko'; $env:CHROMEM_BUDGET=2400
//   node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/candidates.harness.ts
// Offline: no network, no key, synthetic text only. The dense side is the synthetic concept embedder (embed.mjs), not a model.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { RARE_SHARE } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { fuseOrders } from '../../../src/ts/process/memory/chroMemory/dense'
import { makeCorpus } from './dataset.mjs'
import { CONTEXTS, lastMessages, priorMessages } from './context.mjs'
import { allSpecs, denseOf, generate, lexOf, TODAY_WIDTH, type DenseRes, type GenSpec, type LexRes } from './candidates'
import { approxTokens, buildCase, packOrder, rankQuery, relevantUnits, type BenchChat } from './engine'
import { scoreOrder } from './score'
import { mean, percentile, recallAt, stderr } from './metrics.mjs'

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const num = (k: string, d: number): number => {
    const v = Number(process.env[k])
    return Number.isFinite(v) && v > 0 ? v : d
}
const CHATS = num('CHROMEM_CHATS', 3)
const RECORDS = num('CHROMEM_RECORDS', 600)
const FACTS = num('CHROMEM_FACTS', 24)
const BUDGET = num('CHROMEM_BUDGET', 2400)
const LANGS = (process.env.CHROMEM_LANGS ?? 'en,ko').split(',').map((s) => s.trim()).filter(Boolean)

function outDir(): string {
    const dir = path.resolve(process.env.CHROMEM_OUT ?? path.join(os.tmpdir(), 'chromem-cand-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('CHROMEM_OUT must be outside the repository')
    return dir
}

function hardware() {
    const cpus = os.cpus()
    return { cpu: cpus[0]?.model ?? 'unknown', logicalCores: cpus.length, ramGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10, node: process.version, platform: `${os.platform()} ${os.release()}`, gpu: 'not used' }
}

interface Row {
    r30: number
    r60: number
    p5: number
    setRecall: number
    setSize: number
    packRecall: number
    packTokens: number
    packLines: number
    /** The injected tokens if only the candidate list reached the packer (differs from packTokens only under today's full order). */
    candTokens: number
    /** Approximate tokens of the gold units inside the candidate list: what a perfect judge could inject. */
    goldTokens: number
    ms: number
    embedMs: number
    relevantTotal: number
}

describe('candidate harness sanity', () => {
    test('today generator reproduces the baseline hybrid order', () => {
        const spec = allSpecs().find((s) => s.id === 'rrf N1 M1') as GenSpec
        for (const chat of makeCorpus({ chats: 1, records: RECORDS, facts: FACTS }) as BenchChat[]) {
            const c = buildCase(chat)
            for (const q of chat.queries.slice(0, 30)) {
                const g = generate(c, spec, lexOf(c, q.text), denseOf(c, q.text))
                const base = rankQuery(c, q.text, 'hybrid').order
                expect(g.order.length).toBe(base.length)
                expect(g.order.every((u, i) => u === base[i])).toBe(true)
            }
        }
    })
    test('union is exactly the two capped lists, deduplicated, in fused order', () => {
        for (const chat of makeCorpus({ chats: 1, records: RECORDS, facts: FACTS }) as BenchChat[]) {
            const c = buildCase(chat)
            for (const q of chat.queries.slice(0, 30)) {
                const lex = lexOf(c, q.text)
                const dense = denseOf(c, q.text)
                for (const [L, D] of [[10, 10], [30, 30], [0, 20], [20, 0]]) {
                    const spec: GenSpec = { id: 'u', mode: 'union', lexN: 1, denseM: 1, L, D }
                    const g = generate(c, spec, lex, dense)
                    const want = new Set([...lex.order.slice(0, Math.min(L, lex.scored)), ...dense.top.slice(0, D).map((i) => c.units[i])])
                    expect(new Set(g.order).size).toBe(g.order.length)
                    expect(new Set(g.order)).toEqual(want)
                }
            }
        }
    })
    test('an uncapped union is the head of the fused order', () => {
        for (const chat of makeCorpus({ chats: 1, records: RECORDS, facts: FACTS }) as BenchChat[]) {
            const c = buildCase(chat)
            for (const q of chat.queries.slice(0, 30)) {
                const lex = lexOf(c, q.text)
                const dense = denseOf(c, q.text)
                const g = generate(c, { id: 'u', mode: 'union', lexN: 1, denseM: 1, L: 1000, D: 1000 }, lex, dense)
                const fused = fuseOrders(lex.order, lex.scored, c.units, dense.top).order
                expect(g.order.every((u, i) => u === fused[i])).toBe(true)
            }
        }
    })
    test('a unit past the lexical cap is not a candidate', () => {
        const chat = (makeCorpus({ chats: 1, records: RECORDS, facts: FACTS }) as BenchChat[])[0]
        const c = buildCase(chat)
        const q = chat.queries[0]
        const lex = lexOf(c, q.text)
        const g = generate(c, { id: 'l', mode: 'lex', lexN: 1, denseM: 1, L: 2 }, lex, denseOf(c, q.text))
        expect(g.order.length).toBe(Math.min(2, lex.scored))
    })
    test('context messages: lead names the fact, neutral does not, and the corpus is untouched', () => {
        const a = makeCorpus({ chats: 1, records: RECORDS, facts: FACTS })
        const b = makeCorpus({ chats: 1, records: RECORDS, facts: FACTS })
        for (const chat of a as Array<BenchChat & { facts: Array<{ tok: string, actor: string }> }>) {
            for (const q of chat.queries) {
                const tok = chat.facts[q.fact].tok
                const [n2, n1] = priorMessages(chat, q, 'neutral')
                expect(n2.includes(tok) || n1.includes(tok)).toBe(false)
                const l1 = priorMessages(chat, q, 'lead1')
                expect(l1[1].includes(tok)).toBe(true)
                expect(l1[0].includes(tok)).toBe(false)
                const l2 = priorMessages(chat, q, 'lead2')
                expect(l2[0].includes(tok)).toBe(true)
                expect(l2[1].includes(tok)).toBe(false)
                expect(priorMessages(chat, q, 'lead1')).toEqual(l1)
                expect(lastMessages(l1, q.text, 1)).toBe(q.text)
                expect(lastMessages(l1, q.text, 2)).toBe(`${l1[1]}\n${q.text}`)
            }
        }
        expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    })
    test('unit-level gold survives: every query has gold units and the share used by the sweep is stable', () => {
        for (const chat of makeCorpus({ chats: 1, records: RECORDS, facts: FACTS }) as BenchChat[]) {
            const c = buildCase(chat)
            for (const q of chat.queries) expect(relevantUnits(c, q).size).toBeGreaterThanOrEqual(2)
        }
        expect(RARE_SHARE).toBe(0.005)
    })
})

describe('candidate generators', () => {
    test('sweeps union size and multi-message queries across the synthetic corpus', async () => {
        const specs = allSpecs()
        const corpus = makeCorpus({ langs: LANGS, chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        const acc = new Map<string, Row[]>()
        let units = 0
        let cases = 0
        for (const chat of corpus) {
            const c = buildCase(chat)
            units += c.units.length
            cases++
            for (const q of chat.queries) {
                const rel = relevantUnits(c, q)
                for (const ctx of CONTEXTS) {
                    const priors = priorMessages(chat, q, ctx)
                    const lexBy = new Map<number, LexRes>()
                    const denseBy = new Map<number, DenseRes>()
                    for (const s of specs) {
                        if (!lexBy.has(s.lexN)) lexBy.set(s.lexN, lexOf(c, lastMessages(priors, q.text, s.lexN)))
                        if (!denseBy.has(s.denseM)) denseBy.set(s.denseM, denseOf(c, lastMessages(priors, q.text, s.denseM)))
                    }
                    for (const spec of specs) {
                        const g = generate(c, spec, lexBy.get(spec.lexN)!, denseBy.get(spec.denseM)!)
                        const packed = await packOrder(c, g.order, BUDGET)
                        const sc = scoreOrder(g.order, rel, packed)
                        const flags = g.order.map((u) => rel.has(u))
                        const inCands = g.cands.filter((u) => rel.has(u))
                        const candTokens = g.cands === g.order ? packed.tokens : (await packOrder(c, g.cands, BUDGET)).tokens
                        const row: Row = {
                            r30: sc.r30,
                            r60: recallAt(flags, 60, rel.size),
                            p5: sc.p5,
                            setRecall: rel.size ? inCands.length / rel.size : 0,
                            setSize: g.cands.length,
                            packRecall: sc.packRecall,
                            packTokens: sc.packTokens,
                            packLines: sc.packLines,
                            candTokens,
                            goldTokens: inCands.reduce((t, u) => t + approxTokens(u.text), 0),
                            ms: g.ms,
                            embedMs: g.embedMs,
                            relevantTotal: rel.size,
                        }
                        for (const key of [`${spec.id}|${ctx}|${chat.lang}|${q.kind}`, `${spec.id}|${ctx}|${chat.lang}|all`, `${spec.id}|${ctx}|all|${q.kind}`, `${spec.id}|${ctx}|all|all`]) {
                            if (!acc.has(key)) acc.set(key, [])
                            acc.get(key)!.push(row)
                        }
                    }
                }
            }
        }
        const keys = ['r30', 'r60', 'p5', 'setRecall', 'setSize', 'packRecall', 'packTokens', 'packLines', 'candTokens', 'goldTokens', 'ms', 'embedMs'] as const
        const rows = [...acc].map(([key, v]) => {
            const [gen, ctx, lang, kind] = key.split('|')
            const out: Record<string, number | string> = { gen, ctx, lang, kind, n: v.length }
            for (const k of keys) {
                out[k] = mean(v.map((r) => r[k]))
                out[`${k}Se`] = stderr(v.map((r) => r[k]))
            }
            const ms = v.map((r) => r.ms).sort((a, b) => a - b)
            out.p50Ms = percentile(ms, 50)
            out.p95Ms = percentile(ms, 95)
            return out
        })
        const report = {
            issue: 1002,
            generatedAt: new Date().toISOString(),
            note: 'Synthetic data only. The dense side is a synthetic concept embedder, not a model; context conditions lead1 and lead2 are assumptions. Latencies are best-case lower bounds on this hardware and exclude the query embed call.',
            hardware: hardware(),
            settings: { chats: CHATS, records: RECORDS, facts: FACTS, budget: BUDGET, langs: LANGS, todayWidth: TODAY_WIDTH, avgUnitsPerChat: Math.round(units / cases), counter: 'approxTokens (Hangul 1 per syllable, other chars/4)' },
            specs,
            rows,
        }
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'candidates.json'), JSON.stringify(report, null, 2))
        const f = (x: unknown, d = 3) => Number(x).toFixed(d)
        const md = ['| gen | ctx | lang | kind | n | R@30 | R@60 | setRecall | setSize | packRecall | packTok | candTok | goldTok | lines | p50 ms | p95 ms |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
        for (const r of rows.sort((a, b) => String(a.ctx).localeCompare(String(b.ctx)) || String(a.lang).localeCompare(String(b.lang)) || String(a.kind).localeCompare(String(b.kind)))) {
            md.push(`| ${r.gen} | ${r.ctx} | ${r.lang} | ${r.kind} | ${r.n} | ${f(r.r30)} | ${f(r.r60)} | ${f(r.setRecall)} | ${f(r.setSize, 1)} | ${f(r.packRecall)} | ${f(r.packTokens, 0)} | ${f(r.candTokens, 0)} | ${f(r.goldTokens, 0)} | ${f(r.packLines, 1)} | ${f(r.p50Ms, 2)} | ${f(r.p95Ms, 2)} |`)
        }
        fs.writeFileSync(path.join(dir, 'candidates.md'), md.join('\n') + '\n')
        expect(rows.length).toBe(specs.length * CONTEXTS.length * (LANGS.length + 1) * 4)
    }, 1_800_000)
})
