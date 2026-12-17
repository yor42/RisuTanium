// @vitest-environment node
// Hybrid recall bench (B1.0, issue #2162). Synthetic data only. CI skips this file; run it by hand:
//   $env:HYBRID_BENCH_OUT = "<dir under the temp folder>"                    (default: <temp>/hybrid-bench-out)
//   $env:HYBRID_BENCH_QUICK = "1"                                            (optional: small sizes, smoke run)
//   node node_modules/vitest/vitest.mjs run --config Agents/Tools/hybrid-recall-bench/vitest.hybrid.config.ts Agents/Tools/hybrid-recall-bench/bench.harness.ts
// It drives the shipped ChroMemory lexical modules (ChatUnitIndex, packUnits) unchanged and writes results.json and
// tables.md to the out folder.
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import v8 from 'node:v8'
import vm from 'node:vm'
import { beforeAll, describe, expect, test } from 'vitest'
import { ChatUnitIndex, RARE_SHARE, recordKeysOf, type IndexedUnit } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { SHADOW_COUNT_CAP, packUnits, type PackLine } from '../../../src/ts/process/memory/chroMemory/pack'
import type { MessageRecord } from '../../../src/ts/process/memory/chroMemory/records'
import { STYLES, genConversations, genNotes, mergeFixtures, rng, type Fixture, type Lang, type QueryCase, type QueryStyle } from './gen'

interface Counter { len(s: string): number }
let counter: Counter

const SEED = 20261217
const CONV_SIZES = process.env.HYBRID_BENCH_QUICK ? [200, 1000] : [200, 1000, 2000, 5000, 20000]
const NOTE_SIZES = process.env.HYBRID_BENCH_QUICK ? [50, 200] : [50, 200, 1000, 5000]
const OUT = process.env.HYBRID_BENCH_OUT ?? path.join(os.tmpdir(), 'hybrid-bench-out')

// Spec starting limits (Agents/RisuTanium-Hybrid-Assistant-v2.md section 8) and the shipped ChroMemory budget.
const HYBRID = { items: 8, total: 1024, perItem: 384 }
const CHROMEMORY_BUDGETS = [2400, 1228] // min(2400, 15% of context): 32k and 8k context windows

const gc: () => void = (() => {
    v8.setFlagsFromString('--expose-gc')
    return vm.runInNewContext('gc') as () => void
})()
const heap = (): number => {
    for (let i = 0; i < 3; i++) gc()
    return process.memoryUsage().heapUsed
}

const pct = (xs: number[], q: number): number => {
    if (!xs.length) return 0
    const s = [...xs].sort((a, b) => a - b)
    return s[Math.max(0, Math.ceil(q * s.length) - 1)]
}
const median = (xs: number[]): number => pct(xs, 0.5)
const lat = (xs: number[]) => ({ n: xs.length, p50: pct(xs, 0.5), p95: pct(xs, 0.95), p99: pct(xs, 0.99), max: Math.max(0, ...xs) })

const cpSlice = (text: string, n: number): string => Array.from(text).slice(0, n).join('')

/** Cuts `text` so that prefix + text counts at most `cap` tokens (binary search on code points). */
function fitTokens(prefix: string, text: string, cap: number): { text: string, cut: boolean } {
    if (counter.len(prefix + text) <= cap) return { text, cut: false }
    let lo = 0
    let hi = Array.from(text).length
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (counter.len(prefix + cpSlice(text, mid)) <= cap) lo = mid
        else hi = mid - 1
    }
    return { text: cpSlice(text, lo), cut: true }
}

interface Ctx {
    idx: ChatUnitIndex
    records: readonly MessageRecord[]
    posOfKey: Map<string, number>
}

const lineOf = (c: Ctx, u: IndexedUnit, rank: number, text: string): PackLine => {
    const pos = c.posOfKey.get(u.key) ?? 0
    return { unit: u, pos, label: String(pos), name: c.records[pos].name, text, rank }
}

async function packHybrid(c: Ctx, order: readonly IndexedUnit[], take: number) {
    const lines: PackLine[] = []
    let cuts = 0
    for (let i = 0; i < Math.min(take, HYBRID.items); i++) {
        const u = order[i]
        const pos = c.posOfKey.get(u.key) ?? 0
        const fit = fitTokens(`[#${pos}] ${c.records[pos].name}: `, u.text, HYBRID.perItem)
        if (fit.cut) cuts++
        lines.push(lineOf(c, u, i, fit.text))
    }
    const res = await packUnits({
        lines,
        budget: HYBRID.total,
        countText: async (t) => counter.len(t),
        countBlock: async (b) => counter.len(b),
        maxCounts: Infinity,
    })
    return { res, cuts }
}

async function packChroMemory(c: Ctx, order: readonly IndexedUnit[], scored: number, budget: number) {
    return packUnits({
        lines: (i) => (i < scored ? lineOf(c, order[i], i, order[i].text) : undefined),
        budget,
        countText: async (t) => counter.len(t),
        countBlock: async (b) => counter.len(b),
        maxCounts: SHADOW_COUNT_CAP,
    })
}

interface Agg { n: number, rank1: number, rank5: number, rank8: number, rank30: number, ctxRank8: number, packHybrid: number, packHybridCut: number, packC2400: number, packC1228: number, recencyHybrid: number, picksHybrid: number, tokensHybrid: number, picksC2400: number, tokensC2400: number }
const zeroAgg = (): Agg => ({ n: 0, rank1: 0, rank5: 0, rank8: 0, rank30: 0, ctxRank8: 0, packHybrid: 0, packHybridCut: 0, packC2400: 0, packC1228: 0, recencyHybrid: 0, picksHybrid: 0, tokensHybrid: 0, picksC2400: 0, tokensC2400: 0 })

interface Cell {
    kind: 'conversations' | 'notes'
    lang: Lang | 'mix'
    size: number
    records: number
    units: number
    codePoints: number
    facts: number
    build: { freshMsMedian: number, incrementalMsMedian: number, midRemovalMsMedian: number }
    heap: { indexBytes: number, bytesPerUnit: number, bytesPerKCodePoint: number, recordBytes: number }
    tokens: { unitMean: number, tokensPerCodePoint: number, shareUnitsOverItemCap: number, sampled: number }
    quality: Record<QueryStyle, Agg>
    latencyMs: { rank: ReturnType<typeof lat>, rankWithContext: ReturnType<typeof lat>, retrievalColdCounter: ReturnType<typeof lat>, retrievalWarmCounter: ReturnType<typeof lat> }
}

async function runCell(kind: Cell['kind'], lang: Cell['lang'], size: number, fx: Fixture): Promise<Cell> {
    const records = fx.records
    const reps = records.length > 5000 ? 3 : 5

    // Build time: fresh index each rep.
    const fresh: number[] = []
    for (let i = 0; i < reps; i++) {
        const idx = new ChatUnitIndex('bench')
        const t0 = performance.now()
        idx.reconcile(records)
        fresh.push(performance.now() - t0)
    }

    // RAM: heap after gc with the records already held, before and after one index build.
    const deltas: number[] = []
    const held: ChatUnitIndex[] = []
    for (let i = 0; i < 3; i++) {
        const h0 = heap()
        const built = new ChatUnitIndex('bench')
        built.reconcile(records)
        held.push(built)
        deltas.push(heap() - h0)
    }
    const heldUnits = held.reduce((n, x) => n + x.unitCount, 0)
    held.length = 0
    expect(heldUnits).toBeGreaterThan(0)
    const indexBytes = median(deltas)

    const idx = new ChatUnitIndex('bench')
    idx.reconcile(records)
    const units = idx.units()
    const posOfKey = new Map<string, number>()
    recordKeysOf(records).forEach((k, i) => posOfKey.set(k, i))
    const ctx: Ctx = { idx, records, posOfKey }

    // Incremental append of one user/assistant pair, then a mid-removal rebuild.
    const incr: number[] = []
    {
        const tail = new ChatUnitIndex('bench')
        let d0: MessageRecord[] = [...records]
        tail.reconcile(d0)
        for (let i = 0; i < 20; i++) {
            const a = { ...records[records.length - 1], chatId: 'append', index: 2 * i, role: 'user' as const, rawHash: `a${i}`, preWrap: `New appended message number ${i} about nothing`, name: 'User' }
            const b = { ...a, index: 2 * i + 1, role: 'char' as const, rawHash: `b${i}`, name: 'Assistant' }
            d0 = [...d0, a, b]
            const t0 = performance.now()
            tail.reconcile(d0)
            incr.push(performance.now() - t0)
        }
    }
    const midRemoval: number[] = []
    for (let i = 0; i < reps; i++) {
        const m = new ChatUnitIndex('bench')
        m.reconcile(records)
        const d1 = records.filter((_, j) => j !== Math.floor(records.length / 2))
        const t0 = performance.now()
        m.reconcile(d1)
        midRemoval.push(performance.now() - t0)
    }

    // Tokens per unit under the app's default counter (llama3 tokenizer, as the ltm-eval S0 harness).
    const step = Math.max(1, Math.floor(units.length / 1500))
    let tokSum = 0
    let cpSum = 0
    let over = 0
    let sampled = 0
    for (let i = 0; i < units.length; i += step) {
        const u = units[i]
        const t = counter.len(`[#0] ${records[posOfKey.get(u.key) ?? 0].name}: ${u.text}`)
        tokSum += t
        cpSum += Array.from(u.text).length
        if (t > HYBRID.perItem) over++
        sampled++
    }

    // Gold unit of each fact: the unit whose text holds the unique value.
    const goldOf = new Map<string, IndexedUnit>()
    const valueOf = new Map<string, string>()
    for (const f of fx.facts) {
        valueOf.set(f.id, f.value)
        const u = units.find((x) => x.text.includes(f.value))
        if (u) goldOf.set(f.id, u)
    }
    const r = rng(SEED + size)
    const earlierFor = (q: QueryCase): string[] => {
        const pool = fx.earlierUser.filter((t) => (q.lang === 'ko') === /[가-힣]/.test(t))
        return [pool[Math.floor(r() * pool.length)] ?? '', pool[Math.floor(r() * pool.length)] ?? '']
    }
    const queries = fx.queries.filter((q) => goldOf.has(q.factId))
    const earlier = queries.map(earlierFor)

    const quality = Object.fromEntries(STYLES.map((s) => [s, zeroAgg()])) as Record<QueryStyle, Agg>
    const tRank: number[] = []
    const tCtx: number[] = []
    const tCold: number[] = []
    const tWarm: number[] = []

    for (let pass = 0; pass < 3; pass++) {
        for (let qi = 0; qi < queries.length; qi++) {
            const q = queries[qi]
            const gold = goldOf.get(q.factId)!
            const value = valueOf.get(q.factId)!
            const t0 = performance.now()
            const rk = idx.rank(q.text, RARE_SHARE)
            const t1 = performance.now()
            const { res } = await packHybrid(ctx, rk.order, rk.scored)
            const t2 = performance.now()
            const rc = idx.rankWithContext(q.text, earlier[qi], RARE_SHARE)
            const t3 = performance.now()
            if (pass === 0) tCold.push(t2 - t0)
            else {
                tRank.push(t1 - t0)
                tWarm.push(t2 - t0)
                tCtx.push(t3 - t2)
            }
            if (pass !== 0) continue

            const a = quality[q.style]
            a.n++
            const at = rk.order.indexOf(gold)
            const within = (k: number): number => (at >= 0 && at < rk.scored && at < k ? 1 : 0)
            a.rank1 += within(1)
            a.rank5 += within(5)
            a.rank8 += within(8)
            a.rank30 += within(30)
            const atC = rc.order.indexOf(gold)
            a.ctxRank8 += atC >= 0 && atC < rc.scored && atC < 8 ? 1 : 0
            const hitIn = (picks: PackLine[]): number => (picks.some((p) => p.unit === gold && p.text.includes(value)) ? 1 : 0)
            a.packHybrid += hitIn(res.picks)
            a.picksHybrid += res.picks.length
            a.tokensHybrid += res.T
            const full = await packChroMemory(ctx, rk.order, rk.scored, CHROMEMORY_BUDGETS[0])
            a.packC2400 += hitIn(full.picks)
            a.picksC2400 += full.picks.length
            a.tokensC2400 += full.T
            a.packC1228 += hitIn((await packChroMemory(ctx, rk.order, rk.scored, CHROMEMORY_BUDGETS[1])).picks)
            // Same pack with the newest units instead of the ranked ones: what recency alone would deliver.
            const newest = [...units].reverse().slice(0, HYBRID.items)
            a.recencyHybrid += hitIn((await packHybrid(ctx, newest, HYBRID.items)).res.picks)
            // A gold unit cut by the per-item cap loses its value: counted separately.
            const cutHit = rk.order.slice(0, Math.min(rk.scored, HYBRID.items)).includes(gold) && !hitIn(res.picks) ? 1 : 0
            a.packHybridCut += cutHit
        }
    }

    return {
        kind,
        lang,
        size,
        records: records.length,
        units: units.length,
        codePoints: fx.textCodePoints,
        facts: fx.facts.length,
        build: { freshMsMedian: median(fresh), incrementalMsMedian: median(incr), midRemovalMsMedian: median(midRemoval) },
        heap: { indexBytes, bytesPerUnit: indexBytes / units.length, bytesPerKCodePoint: (indexBytes / fx.textCodePoints) * 1000, recordBytes: 0 },
        tokens: { unitMean: tokSum / sampled, tokensPerCodePoint: tokSum / cpSum, shareUnitsOverItemCap: over / sampled, sampled },
        quality,
        latencyMs: { rank: lat(tRank), rankWithContext: lat(tCtx), retrievalColdCounter: lat(tCold), retrievalWarmCounter: lat(tWarm) },
    }
}

function fixtureFor(kind: Cell['kind'], lang: Cell['lang'], size: number): Fixture {
    const one = (l: Lang, n: number) => (kind === 'conversations' ? genConversations({ lang: l, messages: n, seed: SEED }) : genNotes({ lang: l, notes: n, seed: SEED }))
    if (lang === 'mix') return mergeFixtures(one('en', Math.ceil(size / 2)), one('ko', Math.floor(size / 2)))
    return one(lang, size)
}

const f2 = (x: number): string => x.toFixed(2)
const f1 = (x: number): string => x.toFixed(1)
const mib = (b: number): string => (b / 1048576).toFixed(1)

function tables(cells: Cell[]): string {
    const out: string[] = []
    for (const kind of ['conversations', 'notes'] as const) {
        const cs = cells.filter((c) => c.kind === kind)
        const unit = kind === 'conversations' ? 'messages' : 'notes'
        out.push(`### Recall, ${kind}: pack hit rate under the Hybrid limits (8 items, 1,024 tokens, 384 per item)`, '', `| lang | ${unit} | units | facts | direct | topical | partial | paraphrase | recency-only (all styles) |`, '|---|---|---|---|---|---|---|---|---|')
        for (const c of cs) {
            const q = c.quality
            const rate = (s: QueryStyle) => f2(q[s].packHybrid / Math.max(1, q[s].n))
            const rec = STYLES.reduce((n, s) => n + q[s].recencyHybrid, 0) / Math.max(1, STYLES.reduce((n, s) => n + q[s].n, 0))
            out.push(`| ${c.lang} | ${c.size} | ${c.units} | ${c.facts} | ${rate('direct')} | ${rate('topical')} | ${rate('partial')} | ${rate('paraphrase')} | ${f2(rec)} |`)
        }
        out.push('', `### Recall, ${kind}: rank hit@1 / @8 / @30 (scored units only) and the three pack profiles, topical style`, '', `| lang | ${unit} | @1 | @8 | @30 | pack Hybrid | pack 2400 | pack 1228 | @8 with 2 earlier msgs | gold cut by item cap |`, '|---|---|---|---|---|---|---|---|---|---|')
        for (const c of cs) {
            const a = c.quality.topical
            const n = Math.max(1, a.n)
            out.push(`| ${c.lang} | ${c.size} | ${f2(a.rank1 / n)} | ${f2(a.rank8 / n)} | ${f2(a.rank30 / n)} | ${f2(a.packHybrid / n)} | ${f2(a.packC2400 / n)} | ${f2(a.packC1228 / n)} | ${f2(a.ctxRank8 / n)} | ${f2(a.packHybridCut / n)} |`)
        }
        out.push('', `### Cost, ${kind}`, '', `| lang | ${unit} | code points | build ms (fresh) | append pair ms | mid-removal ms | rank p50 / p95 ms | retrieval p50 / p95 ms (cold counter) | retrieval p95 ms (warm) | index MiB | bytes per 1k code points | tokens per code point | units over 384 tokens |`, '|---|---|---|---|---|---|---|---|---|---|---|---|---|')
        for (const c of cs) {
            out.push(`| ${c.lang} | ${c.size} | ${c.codePoints} | ${f1(c.build.freshMsMedian)} | ${f2(c.build.incrementalMsMedian)} | ${f1(c.build.midRemovalMsMedian)} | ${f2(c.latencyMs.rank.p50)} / ${f2(c.latencyMs.rank.p95)} | ${f2(c.latencyMs.retrievalColdCounter.p50)} / ${f2(c.latencyMs.retrievalColdCounter.p95)} | ${f2(c.latencyMs.retrievalWarmCounter.p95)} | ${mib(c.heap.indexBytes)} | ${Math.round(c.heap.bytesPerKCodePoint)} | ${f2(c.tokens.tokensPerCodePoint)} | ${f2(c.tokens.shareUnitsOverItemCap)} |`)
        }
        out.push('')
    }
    return out.join('\n')
}

beforeAll(async () => {
    const mod = (await import(/* @vite-ignore */ pathToFileURL(fileURLToPath(new URL('../ltm-eval/s0/counter.mjs', import.meta.url))).href)) as { loadCounter(k: string): Promise<Counter> }
    counter = await mod.loadCounter('llama3')
})

describe('fixture', () => {
    test('is deterministic and every planted value occurs in exactly one record', () => {
        for (const lang of ['en', 'ko'] as const) {
            const a = genConversations({ lang, messages: 1000, seed: SEED })
            const b = genConversations({ lang, messages: 1000, seed: SEED })
            expect(b.records).toEqual(a.records)
            for (const f of a.facts) {
                expect(a.records.filter((r) => r.preWrap.includes(f.value)).length).toBe(1)
                expect(a.records.some((r) => r.preWrap.includes(f.synTopic) || r.preWrap.includes(f.synContext))).toBe(false)
            }
            const n = genNotes({ lang, notes: 200, seed: SEED })
            for (const f of n.facts) expect(n.records.filter((r) => r.preWrap.includes(f.value)).length).toBe(1)
            expect(n.records.length).toBe(200)
        }
    })

    test('a direct query finds its gold unit first on a small notes corpus', () => {
        for (const lang of ['en', 'ko'] as const) {
            const fx = genNotes({ lang, notes: 200, seed: SEED })
            const idx = new ChatUnitIndex('t')
            idx.reconcile(fx.records)
            const direct = fx.queries.filter((q) => q.style === 'direct')
            let hit = 0
            for (const q of direct) {
                const top = idx.rank(q.text, RARE_SHARE).order[0]
                if (top.text.includes(fx.facts.find((f) => f.id === q.factId)!.value)) hit++
            }
            expect(hit / direct.length).toBeGreaterThan(0.9)
        }
    })
})

describe('bench', () => {
    test('measure all cells', async () => {
        const cells: Cell[] = []
        for (const kind of ['notes', 'conversations'] as const) {
            for (const size of kind === 'notes' ? NOTE_SIZES : CONV_SIZES) {
                for (const lang of ['en', 'ko', 'mix'] as const) {
                    const t0 = performance.now()
                    cells.push(await runCell(kind, lang, size, fixtureFor(kind, lang, size)))
                    fs.mkdirSync(OUT, { recursive: true })
                    fs.appendFileSync(path.join(OUT, 'progress.log'), `${kind} ${lang} ${size} ${Math.round(performance.now() - t0)} ms
`)
                }
            }
        }
        let commit = 'unknown'
        try {
            commit = execSync('git rev-parse HEAD', { cwd: fileURLToPath(new URL('../../../', import.meta.url)) }).toString().trim()
        } catch { /* not a git checkout */ }
        const env = {
            date: new Date().toISOString(),
            commit,
            node: process.version,
            platform: `${os.platform()} ${os.release()}`,
            cpu: os.cpus()[0]?.model ?? 'unknown',
            logicalCpus: os.cpus().length,
            ramGiB: Math.round(os.totalmem() / 2 ** 30),
            tokenizer: 'llama3 (app default, GemmaTokenizer over public/token/llama/llama3.json)',
            limits: { hybrid: HYBRID, chromemoryBudgets: CHROMEMORY_BUDGETS, rareShare: RARE_SHARE, seed: SEED },
        }
        fs.mkdirSync(OUT, { recursive: true })
        fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ env, cells }, null, 1))
        fs.writeFileSync(path.join(OUT, 'tables.md'), tables(cells))
        expect(cells.length).toBeGreaterThan(0)
    })
})
