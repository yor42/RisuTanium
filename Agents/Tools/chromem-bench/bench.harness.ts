// @vitest-environment node
// ChroMemory baseline benchmark (#985). CI skips this file; run it by hand, one file at a time:
//   $env:CHROMEM_OUT = "<dir under the temp folder>"          (default: <temp>\chromem-bench-out; refuses a path inside the repo)
//   $env:CHROMEM_CHATS=3; $env:CHROMEM_RECORDS=600; $env:CHROMEM_FACTS=24; $env:CHROMEM_LANGS='en,ko'; $env:CHROMEM_BUDGET=2400
//   node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/bench.harness.ts
// Offline: no network, no key, synthetic text only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { makeCorpus } from './dataset.mjs'
import { buildCase, rankQuery, relevantUnits, type BenchChat, type EngineName } from './engine'
import { scoreRanking } from './score'
import { summarize } from './metrics.mjs'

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
const ENGINES: EngineName[] = ['lexical', 'hybrid', 'dense']
const KINDS = ['direct', 'partial', 'paraphrase']

function outDir(): string {
    const dir = path.resolve(process.env.CHROMEM_OUT ?? path.join(os.tmpdir(), 'chromem-bench-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('CHROMEM_OUT must be outside the repository')
    return dir
}

function hardware() {
    const cpus = os.cpus()
    return { cpu: cpus[0]?.model ?? 'unknown', logicalCores: cpus.length, ramGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10, node: process.version, platform: `${os.platform()} ${os.release()}`, gpu: 'not used' }
}

describe('chromem-bench corpus sanity', () => {
    test('deterministic and fully labelled', () => {
        const a = makeCorpus({ chats: 1, records: RECORDS, facts: FACTS })
        const b = makeCorpus({ chats: 1, records: RECORDS, facts: FACTS })
        expect(JSON.stringify(a)).toBe(JSON.stringify(b))
        for (const chat of a) {
            expect(chat.queries.length).toBe(FACTS * 3)
            for (const q of chat.queries) {
                expect(q.relevant.length).toBeGreaterThanOrEqual(2)
                for (const r of q.relevant) expect(chat.records[r.rec].text.includes(r.marker)).toBe(true)
            }
        }
    })
    test('every query has labelled units in the index', () => {
        for (const chat of makeCorpus({ chats: 1, records: RECORDS, facts: FACTS })) {
            const c = buildCase(chat as BenchChat)
            for (const q of chat.queries) expect(relevantUnits(c, q as never).size).toBeGreaterThanOrEqual(2)
        }
    })
})

describe('chromem-bench baseline', () => {
    test('scores lexical, hybrid and dense on the synthetic corpus', async () => {
        const corpus = makeCorpus({ langs: LANGS, chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        type Row = ReturnType<typeof summarize> & { engine: EngineName, lang: string, kind: string }
        const acc = new Map<string, Array<Awaited<ReturnType<typeof scoreRanking>>['score'] & { rankMs: number, fuseMs: number, packMs: number }>>()
        let units = 0
        let indexMs = 0
        let denseBuildMs = 0
        let cases = 0
        for (const chat of corpus) {
            const c = buildCase(chat)
            units += c.units.length
            indexMs += c.indexMs
            denseBuildMs += c.denseBuildMs
            cases++
            for (const q of chat.queries) {
                const rel = relevantUnits(c, q)
                for (const engine of ENGINES) {
                    const ranked = rankQuery(c, q.text, engine)
                    const { score, packed } = await scoreRanking(c, ranked.order, rel, BUDGET)
                    const lexScored = engine === 'dense' ? NaN : ranked.scored
                    const row = { ...score, rankMs: ranked.rankMs, fuseMs: ranked.fuseMs, packMs: packed.packMs, lexScored }
                    for (const key of [`${engine}|${chat.lang}|${q.kind}`, `${engine}|${chat.lang}|all`, `${engine}|all|${q.kind}`, `${engine}|all|all`]) {
                        if (!acc.has(key)) acc.set(key, [])
                        acc.get(key)!.push(row)
                    }
                }
            }
        }
        const rows: Row[] = []
        for (const [key, v] of acc) {
            const [engine, lang, kind] = key.split('|')
            rows.push({ engine: engine as EngineName, lang, kind, ...summarize(v) })
        }
        const report = {
            issue: 985,
            generatedAt: new Date().toISOString(),
            note: 'Synthetic data only. Numbers are best-case lower bounds on this hardware; the dense engine uses a synthetic concept embedder, not a real model.',
            hardware: hardware(),
            settings: { chats: CHATS, records: RECORDS, facts: FACTS, budget: BUDGET, langs: LANGS, avgUnitsPerChat: Math.round(units / cases), indexBuildMsPerChat: indexMs / cases, denseBuildMsPerChat: denseBuildMs / cases, counter: 'approxTokens (Hangul 1 per syllable, other chars/4)' },
            rows,
        }
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'baseline.json'), JSON.stringify(report, null, 2))
        const f = (x: number, d = 3) => x.toFixed(d)
        const lines = ['| engine | lang | kind | n | P@1 | P@3 | P@5 | R@5 | R@10 | R@30 | MRR | packRecall | packPrec | tokens | lines | scored | p50 ms | p95 ms |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
        for (const r of rows.sort((a, b) => a.lang.localeCompare(b.lang) || a.kind.localeCompare(b.kind) || a.engine.localeCompare(b.engine))) {
            lines.push(`| ${r.engine} | ${r.lang} | ${r.kind} | ${r.n} | ${f(r.p1)} | ${f(r.p3)} | ${f(r.p5)} | ${f(r.r5)} | ${f(r.r10)} | ${f(r.r30)} | ${f(r.mrr)} | ${f(r.packRecall)} | ${f(r.packPrecision)} | ${f(r.packTokens, 0)} | ${f(r.packLines, 1)} | ${Number.isFinite(r.lexScored) ? f(r.lexScored, 0) : '-'} | ${f(r.p50Ms, 2)} | ${f(r.p95Ms, 2)} |`)
        }
        fs.writeFileSync(path.join(dir, 'baseline.md'), lines.join('\n') + '\n')
        expect(rows.length).toBe(ENGINES.length * (LANGS.length + 1) * (KINDS.length + 1))
    }, 600_000)
})
