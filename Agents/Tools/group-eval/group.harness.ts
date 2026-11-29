// Group-chat speaker-order accuracy of the app's own `groupOrder` (src/ts/process/group.ts), offline and free (#993).
// Run:  $env:GROUP_OUT = "$env:TEMP\group-eval-out"
//       node node_modules/vitest/vitest.mjs run --config Agents/Tools/group-eval/vitest.group.config.ts Agents/Tools/group-eval/group.harness.ts
// It calls the shipped `groupOrder` with the app's default member state (`characterTalks` 4/6, every member active), many
// seeded trials per scene, and compares the order with the scene's gold member. No model, no network, no key.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { KINDS, makeScenes } from './dataset.mjs'

// lodash captures Math.random when it loads, so the seedable generator has to exist before `group.ts` is imported.
const rng = vi.hoisted(() => {
    const state = { seed: 1, names: new Map<string, string>() }
    const next = (): number => {
        const a = (state.seed = (state.seed + 0x6D2B79F5) | 0)
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    Math.random = next
    return state
})

// `groupOrder` itself needs only lodash and `findCharacterbyId`; the other imports of group.ts belong to the member-editing
// functions and pull in the whole app, so they are stubbed out and never called here.
vi.mock('src/ts/util', () => ({ findCharacterbyId: (id: string) => ({ name: rng.names.get(id) ?? '' }) }))
vi.mock('src/ts/alert', () => ({}))
vi.mock('src/lang', () => ({}))
vi.mock('src/ts/storage/database.svelte', () => ({}))
vi.mock('src/ts/stores.svelte', () => ({}))
vi.mock('src/ts/process/coldCharacterAccess', () => ({}))
vi.mock('src/ts/process/groupMembers', () => ({}))

import { groupOrder } from 'src/ts/process/group'

const REPO_ROOT = process.cwd() // the run is started from the repository root
const num = (k: string, d: number): number => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d }
const PER_KIND = num('GROUP_PER_KIND', 30)
const TRIALS = num('GROUP_TRIALS', 400)
const TALKNESS = 1 / 6 * 4 // `characterTalks` default for a member (characters.ts, group.ts)

function outDir(): string {
    const dir = path.resolve(process.env.GROUP_OUT ?? path.join(os.tmpdir(), 'group-eval-out'))
    const rel = path.relative(REPO_ROOT, dir)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('GROUP_OUT must be outside the repository')
    return dir
}
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
const stderr = (a: number[]) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1) / a.length) }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
const words = (s: string) => s.split(/\n| /g).map((w) => w.toLocaleLowerCase())

/** The name rule alone, as the first half of `groupOrder`: a member joins when one of the message's space-separated words equals one of its name's words. */
function nameRuleFirst(names: string[], ids: string[], text: string): string | null {
    for (const w of words(text)) for (let i = 0; i < ids.length; i++) if (words(names[i]).includes(w)) return ids[i]
    return null
}

describe('groupOrder accuracy', () => {
    test('a bare name word is matched and a punctuated one is not (real function)', () => {
        rng.names = new Map([['a', 'Mira'], ['b', 'Joss']])
        rng.seed = 5
        const chars = [{ id: 'a', talkness: 0, index: 0 }, { id: 'b', talkness: 0, index: 1 }]
        expect(groupOrder(chars, 'so mira what now')[0].id).toBe('a')
        expect(groupOrder(chars, 'so Mira, what now')).toHaveLength(1) // no word matched, talkness 0: the empty order falls back to one random member
    })

    test('runs the scenes', () => {
        const scenes = makeScenes({ perKind: PER_KIND })
        type Row = { first: number, included: number, len: number, rank: number, nameRuleFirst: number, uniformFirst: number }
        const rows = new Map<string, Row[]>()
        const push = (k: string, r: Row) => { if (!rows.has(k)) rows.set(k, []); rows.get(k)!.push(r) }
        for (const s of scenes) {
            rng.names = new Map(s.members.map((m: { id: string, name: string }) => [m.id, m.name]))
            const chars = s.members.map((m: { id: string }, index: number) => ({ id: m.id, talkness: TALKNESS, index }))
            let first = 0, included = 0, len = 0, rankSum = 0, rankN = 0
            for (let t = 0; t < TRIALS; t++) {
                rng.seed = hash(s.id) + t
                const order = groupOrder(chars.map((c: object) => ({ ...c })) as never, s.last)
                if (order[0].id === s.gold) first++
                const at = order.findIndex((o) => o.id === s.gold)
                if (at >= 0) { included++; rankSum += at; rankN++ }
                len += order.length
            }
            const nr = nameRuleFirst(s.members.map((m: { name: string }) => m.name), s.members.map((m: { id: string }) => m.id), s.last)
            const row: Row = { first: first / TRIALS, included: included / TRIALS, len: len / TRIALS, rank: rankN ? rankSum / rankN : NaN, nameRuleFirst: nr === s.gold ? 1 : 0, uniformFirst: 1 / s.members.length }
            push(`${s.lang}|${s.kind}`, row); push(`${s.lang}|all`, row); push(`all|${s.kind}`, row); push('all|all', row)
        }
        const agg = (rs: Row[]) => ({
            scenes: rs.length,
            goldFirst: mean(rs.map((r) => r.first)), goldFirstSe: stderr(rs.map((r) => r.first)),
            goldIncluded: mean(rs.map((r) => r.included)),
            meanOrderLen: mean(rs.map((r) => r.len)),
            goldRankWhenIncluded: mean(rs.map((r) => r.rank).filter(Number.isFinite)),
            nameRuleFirst: mean(rs.map((r) => r.nameRuleFirst)),
            uniformFirst: mean(rs.map((r) => r.uniformFirst)),
        })
        const results: Record<string, ReturnType<typeof agg>> = {}
        for (const [k, v] of rows) results[k] = agg(v)
        const f = (x: number) => x.toFixed(3)
        const lines = ['| lang | kind | scenes | gold first | se | gold in order | mean order length | gold position when in order | name rule alone, gold first | uniform pick, gold first |', '|---|---|---|---|---|---|---|---|---|---|']
        for (const lang of ['en', 'ko', 'all']) for (const kind of [...KINDS, 'all']) { const a = results[`${lang}|${kind}`]; if (a) lines.push(`| ${lang} | ${kind} | ${a.scenes} | ${f(a.goldFirst)} | ${f(a.goldFirstSe)} | ${f(a.goldIncluded)} | ${f(a.meanOrderLen)} | ${f(a.goldRankWhenIncluded)} | ${f(a.nameRuleFirst)} | ${f(a.uniformFirst)} |`) }
        const dir = outDir()
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'group.json'), JSON.stringify({ issue: 993, generatedAt: new Date().toISOString(), note: 'Synthetic scenes only; the real groupOrder with seeded randomness. Gold is the member the last message is for.', hardware: { cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length, node: process.version, platform: `${os.platform()} ${os.release()}` }, settings: { perKind: PER_KIND, trials: TRIALS, talkness: TALKNESS, scenes: scenes.length }, results }, null, 2))
        fs.writeFileSync(path.join(dir, 'group.md'), lines.join('\n') + '\n')
        expect(scenes.length).toBe(PER_KIND * KINDS.length * 2)
    }, 600_000)
})
