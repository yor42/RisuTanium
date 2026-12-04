// @vitest-environment node
// Synthetic keyword-query trace for #1159: which rare terms the 3-message keyword query adds or drops against the newest
// message alone, per context condition, and what that does to lexical recall (the hybrid vector query is the newest message alone by construction, so the dense side is unchanged). CI skips this file; run it by hand:
//   $env:CHROMEM_OUT = "<dir under the temp folder>"   (default: <temp>\chromem-kwtrace-out; refuses a path inside the repo)
//   $env:CHROMEM_CHATS=3; $env:CHROMEM_RECORDS=600; $env:CHROMEM_FACTS=24; $env:CHROMEM_LANGS='en,ko'
//   node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/keyword-trace.harness.ts
// Offline, synthetic text only. Conditions: neutral / lead1 / lead2 (context.mjs) plus `offtopic`: the earlier user messages
// are the lead sentences of OTHER facts in the same chat (their own actor and item names), the case #1002 did not model.
// The earlier-message shape is an assumption of this study, not a measurement of real chats (see the findings note).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { RARE_SHARE } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { makeCorpus } from './dataset.mjs'
import { priorMessages } from './context.mjs'
import { buildCase, rankQuery, relevantUnits, type BenchChat, type BenchQuery } from './engine'
import { recallAt } from './metrics.mjs'

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const num = (k: string, d: number): number => {
    const v = Number(process.env[k])
    return Number.isFinite(v) && v > 0 ? v : d
}
const CHATS = num('CHROMEM_CHATS', 3)
const RECORDS = num('CHROMEM_RECORDS', 600)
const FACTS = num('CHROMEM_FACTS', 24)
const LANGS = (process.env.CHROMEM_LANGS ?? 'en,ko').split(',').map((s) => s.trim()).filter(Boolean)
const CONDITIONS = ['neutral', 'lead1', 'lead2', 'offtopic'] as const
type Condition = (typeof CONDITIONS)[number]

function outDir(): string {
    const dir = path.resolve(process.env.CHROMEM_OUT ?? path.join(os.tmpdir(), 'chromem-kwtrace-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('CHROMEM_OUT must be outside the repository')
    return dir
}

/** The two earlier user messages for a query under `cond`, oldest first. offtopic reuses the lead sentences of the two facts after the query's own. */
function priors(chat: BenchChat, q: BenchQuery, cond: Condition): string[] {
    if (cond !== 'offtopic') return priorMessages(chat, q, cond)
    const facts = new Set(chat.queries.map((x) => x.fact))
    const ids = [...facts].sort((a, b) => a - b)
    const at = ids.indexOf(q.fact)
    const pick = (k: number) => chat.queries.find((x) => x.fact === ids[(at + k) % ids.length]) as BenchQuery
    return [priorMessages(chat, pick(1), 'lead1')[1], priorMessages(chat, pick(2), 'lead1')[1]]
}

interface Acc { n: number, changed: number, added: number, dropped: number, addedGold: number, addedNoise: number, lexN1: number[], lexN3: number[], lexM: number[], samples: string[] }
const newAcc = (): Acc => ({ n: 0, changed: 0, added: 0, dropped: 0, addedGold: 0, addedNoise: 0, lexN1: [], lexN3: [], lexM: [], samples: [] })

describe('keyword trace', () => {
    test('earlier-message keyword query keeps the vector query untouched and traces added terms', () => {
        const chats = makeCorpus({ chats: CHATS, records: RECORDS, facts: FACTS }) as BenchChat[]
        const table = new Map<string, Acc>()
        for (const chat of chats) {
            const c = buildCase(chat)
            for (const q of chat.queries) {
                const gold = new Set<string>()
                for (const u of relevantUnits(c, q)) for (const t of u.text.toLowerCase().split(/[^\p{L}\p{N}_]+/u)) if (t) gold.add(t)
                for (const cond of CONDITIONS) {
                    const pre = priors(chat, q, cond)
                    const text3 = [...pre, q.text].join('\n')
                    const lex1 = rankQuery(c, q.text, 'lexical')
                    const lex3 = rankQuery(c, text3, 'lexical')
                    const key = `${chat.lang}|${cond}|${q.kind}`
                    const acc = table.get(key) ?? newAcc()
                    table.set(key, acc)
                    const t1 = new Set(lex1.terms)
                    const t3 = new Set(lex3.terms)
                    const added = [...t3].filter((t) => !t1.has(t))
                    const dropped = [...t1].filter((t) => !t3.has(t))
                    acc.n++
                    if (added.length || dropped.length) acc.changed++
                    acc.added += added.length
                    acc.dropped += dropped.length
                    acc.addedGold += added.filter((t) => gold.has(t)).length
                    acc.addedNoise += added.filter((t) => !gold.has(t)).length
                    const rel = relevantUnits(c, q)
                    acc.lexN1.push(recallAt(lex1.order.map((u) => rel.has(u)), 30, rel.size))
                    acc.lexM.push(recallAt(c.index.rankWithContext(q.text, pre, RARE_SHARE).order.map((u) => rel.has(u)), 30, rel.size))
                    acc.lexN3.push(recallAt(lex3.order.map((u) => rel.has(u)), 30, rel.size))
                    if (acc.samples.length < 2 && added.length) acc.samples.push(`${q.id}: +[${added.slice(0, 6).join(', ')}] -[${dropped.slice(0, 4).join(', ')}]`)
                }
            }
        }
        const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
        const f = (x: number) => x.toFixed(3)
        const lines = ['# Keyword-query trace (synthetic, #1159)', '', 'Per language|condition|kind: queries, share whose rare-term set changed, mean added / dropped terms, added terms found in gold text vs not, lexical R@30 newest-only vs 3-message, samples.', '', '| lang | condition | kind | n | changed | added | dropped | added in gold | added not in gold | lexR@30 N1 | lexR@30 joined (PR #1164) | lexR@30 merged | samples |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|']
        for (const [key, a] of [...table.entries()].sort()) {
            const [lang, cond, kind] = key.split('|')
            lines.push(`| ${lang} | ${cond} | ${kind} | ${a.n} | ${f(a.changed / a.n)} | ${f(a.added / a.n)} | ${f(a.dropped / a.n)} | ${f(a.addedGold / a.n)} | ${f(a.addedNoise / a.n)} | ${f(avg(a.lexN1))} | ${f(avg(a.lexN3))} | ${f(avg(a.lexM))} | ${a.samples.join('; ').replace(/\|/g, '/')} |`)
        }
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'keyword-trace.md'), lines.join('\n') + '\n')
        expect(table.size).toBe(LANGS.length * CONDITIONS.length * 3)
    })
})
