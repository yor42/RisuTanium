// Local-model runner: sends synthetic-only prompts, shaped by the app's own request builders, to the maintainer's local
// llama.cpp router and records MEASURED tokens, latency and reasoning handling per row. Assertions are loose (a status,
// a non-empty answer, a keyword, a label inside the offered set), never exact text, because a sampled model varies.
//
//   $env:LOCAL_MODEL_OUT = '<absolute dir outside the repo>'   (default %TEMP%\local-model-out)
//   npx vitest run --config Agents/Tools/local-model/vitest.config.ts
//
// Real app code used: assembleUtilityPrompt (Utility conversation messages) and, for the decision leg, runEmotionDecision
// with prepareLabels/buildDecisionBody/parseDecisionChoice. No app module is modified; the decision leg's fetch is the
// injected seam the module already has. Not application code and not collected by `pnpm test`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir, totalmem } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { assembleUtilityPrompt } from 'src/ts/process/utility/utilityPrompt'
import { DECISION_URL, buildDecisionBody, runEmotionDecision, type DecisionFetch } from 'src/ts/process/emotionDecision'
// @ts-expect-error plain .mjs modules without declarations
import { probe, resolveConfig } from './config.mjs'
// @ts-expect-error plain .mjs modules without declarations
import { createClient } from './client.mjs'

interface Row {
    id: string
    kind: string
    ok: boolean
    note: string
    ms: number
    promptTokens: number | null
    completionTokens: number | null
    tokensPerSecond: number | null
    reasoningChars: number
    answerChars: number
    finish: string | null
}

const REPO_ROOT = resolve(__dirname, '../../..')
const OUT = process.env.LOCAL_MODEL_OUT || join(tmpdir(), 'local-model-out')
const rows: Row[] = []
let info: { baseUrl: string, model: string, loaded: boolean, contextLength: number | null }
let client: { sent: number, post: (body: object) => Promise<Record<string, any>> }
let gpuBefore = ''

function gpu(): string {
    try {
        return execFileSync('nvidia-smi', ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader'], { encoding: 'utf8' }).trim()
    } catch {
        return 'unavailable'
    }
}

function record(id: string, kind: string, r: Record<string, any>, note: string, ok: boolean): void {
    rows.push({
        id, kind, ok, note, ms: Math.round(r.ms ?? 0),
        promptTokens: r.promptTokens ?? null, completionTokens: r.completionTokens ?? null, tokensPerSecond: r.tokensPerSecond ?? null,
        reasoningChars: r.reasoningChars ?? 0, answerChars: (r.answer ?? '').length, finish: r.finish ?? null,
    })
}

beforeAll(async () => {
    expect(isAbsolute(OUT), 'LOCAL_MODEL_OUT must be absolute').toBe(true)
    expect(relative(REPO_ROOT, OUT).startsWith('..'), 'LOCAL_MODEL_OUT must be outside the repository').toBe(true)
    const cfg = resolveConfig(process.env)
    info = await probe(cfg)
    client = createClient(cfg, info.model)
    gpuBefore = gpu()
})

afterAll(() => {
    mkdirSync(OUT, { recursive: true })
    const report = {
        tag: 'MEASURED',
        date: new Date().toISOString(),
        server: info,
        hardware: { cpu: cpus()[0]?.model ?? '', ramGiB: Math.round(totalmem() / 2 ** 30), gpuAtStart: gpuBefore, node: process.version },
        note: 'Best-case desktop hardware with the model resident on the GPU; a lower bound, not a phone or hosted number. A PC perf row taken while this model is loaded must say so.',
        requests: client?.sent ?? 0,
        rows,
    }
    writeFileSync(join(OUT, 'local-model-report.json'), JSON.stringify(report, null, 1))
    console.log('\nlocal-model rows (MEASURED)\nid | ok | ms | prompt | compl | tok/s | reasoningChars | answerChars | finish')
    for (const r of rows) console.log([r.id, r.ok, r.ms, r.promptTokens, r.completionTokens, r.tokensPerSecond?.toFixed(1) ?? '-', r.reasoningChars, r.answerChars, r.finish].join(' | '))
    console.log(`requests ${report.requests}; report in ${OUT}`)
})

const PRESET = { instructions: 'You are a terse assistant. Follow the user\'s instruction exactly and keep answers short.' }

describe('utility conversation request (assembleUtilityPrompt)', () => {
    it('U1 single turn answers a one-word instruction', async () => {
        const messages = assembleUtilityPrompt(PRESET, [{ role: 'user', content: 'Reply with only the word PONG.' }])
        expect(messages[0].role).toBe('system')
        const r = await client.post({ messages, max_tokens: 2048, temperature: 0 })
        const ok = r.ok && /pong/i.test(r.answer)
        record('U1', 'utility', r, r.ok ? 'keyword pong' : r.error, ok)
        expect(r.ok, r.error).toBe(true)
        expect(r.answer).toMatch(/pong/i)
    })

    it('U2 a later turn sees an earlier one', async () => {
        const messages = assembleUtilityPrompt(PRESET, [
            { role: 'user', content: 'For this conversation the code word is BLUEBERRY. Reply OK.' },
            { role: 'assistant', content: 'OK' },
            { role: 'user', content: 'What is the code word? Answer with the word only.' },
        ])
        const r = await client.post({ messages, max_tokens: 2048, temperature: 0 })
        const ok = r.ok && /blueberry/i.test(r.answer)
        record('U2', 'utility', r, r.ok ? 'keyword blueberry' : r.error, ok)
        expect(r.ok, r.error).toBe(true)
        expect(r.answer).toMatch(/blueberry/i)
    })
})

// The app has no compaction request builder yet, so this row composes the shape itself: a system instruction, the older
// turns as one transcript block and a request for a summary. It measures what the local model can do with that shape and
// is not evidence about an app code path.
describe('compaction-shaped summary request (harness-composed)', () => {
    it('C1 summarises a synthetic transcript shorter than itself and keeps the planted facts', async () => {
        const facts = ['Lisbon', 'Thursday', '4 people']
        const turns: string[] = []
        for (let i = 1; i <= 16; i++) {
            turns.push(`user: Planning note ${i}: we compared ferry timetables, packed snacks and chose seat blocks, nothing decided yet beyond small talk.`)
            turns.push(`assistant: Noted ${i}. I will keep the options open and wait for the destination and day.`)
        }
        turns.splice(10, 0, 'user: Decision: the trip goes to Lisbon, leaving Thursday, for 4 people.', 'assistant: Recorded: Lisbon, Thursday, 4 people.')
        const transcript = turns.join('\n')
        const messages = assembleUtilityPrompt({ instructions: 'You compact conversation history. Write a short summary that keeps every decision and number. Output only the summary.' }, [
            { role: 'user', content: `Summarise this earlier conversation:\n\n${transcript}` },
        ])
        const r = await client.post({ messages, max_tokens: 3000, temperature: 0 })
        const kept = facts.filter((f) => r.answer?.toLowerCase().includes(f.toLowerCase())).length
        const ok = r.ok && r.answer.length > 0 && r.answer.length < transcript.length && kept >= 2
        record('C1', 'compaction-shaped', r, `kept ${kept}/3 facts; ${r.answer?.length ?? 0} of ${transcript.length} chars`, ok)
        expect(r.ok, r.error).toBe(true)
        expect(r.answer.length).toBeGreaterThan(0)
        expect(r.answer.length).toBeLessThan(transcript.length)
        expect(kept).toBeGreaterThanOrEqual(2)
    })
})

// The decision leg: the app's own runEmotionDecision builds the Decisions-API request (buildDecisionBody). The local
// server has no Decisions API, so the injected fetch answers it by turning the same body into a chat completion whose
// JSON-schema enum is the criteria keys. No key is read from anywhere; the dummy below is not a secret. The fetch refuses
// any URL other than DECISION_URL, which proves the real request builder ran, and posts nowhere but the loopback client.
describe('decision leg (runEmotionDecision, real request shape, local answer)', () => {
    const LABELS = ['happy', 'angry', 'sad', 'neutral']
    const ITEMS: { state: string, gold: string }[] = [
        { state: 'She laughed out loud and hugged him, thrilled that the surprise party worked.', gold: 'happy' },
        { state: 'He slammed the door and shouted that he had had enough of the lies.', gold: 'angry' },
        { state: 'She sat alone by the window, tears falling, missing the friend who had moved away.', gold: 'sad' },
        { state: 'He read the timetable, folded the paper and walked to the platform.', gold: 'neutral' },
    ]
    const ctx: { urls: string[], bodies: object[] } = { urls: [], bodies: [] }

    const localFetch: DecisionFetch = async (url, args) => {
        ctx.urls.push(url)
        if (url !== DECISION_URL) throw new Error('unexpected url')
        ctx.bodies.push(args.body)
        const body = args.body as { state: string, questions: { emotion: { instructions: string, criteria: Record<string, string> } } }
        const q = body.questions.emotion
        const labels = Object.keys(q.criteria)
        const prompt = `${q.instructions}\nOptions:\n${labels.map((l) => `- ${l}: ${q.criteria[l]}`).join('\n')}\n\nText:\n${body.state}`
        const r = await client.post({
            messages: [{ role: 'user', content: prompt }],
            max_tokens: 2048,
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'emotion', strict: true, schema: { type: 'object', properties: { emotion: { type: 'string', enum: labels } }, required: ['emotion'], additionalProperties: false } } },
        })
        last = r
        if (!r.ok) return { ok: false, data: null, status: r.status }
        let choice: unknown
        try { choice = JSON.parse(r.answer).emotion } catch { choice = undefined }
        return { ok: true, status: 200, data: choice === undefined ? {} : { answers: { emotion: { type: 'choice', choice } } } }
    }
    let last: Record<string, any> = {}

    it('D1 every item gets a pick inside the offered set; most match the gold label', async () => {
        let correct = 0
        let picks = 0
        let before = client.sent
        for (const [i, item] of ITEMS.entries()) {
            const outcome = await runEmotionDecision({
                labels: LABELS, state: item.state, model: info.model,
                readKey: () => 'local-no-key', resolve: async (v) => v, fetch: localFetch,
                timeoutMs: 120000, graceMs: 5000,
            })
            const isPick = outcome.kind === 'pick' && LABELS.includes(outcome.label)
            const hit = outcome.kind === 'pick' && outcome.label === item.gold
            if (isPick) picks++
            if (hit) correct++
            record(`D1.${i + 1}`, 'decision-leg', last, `${outcome.kind}${outcome.kind === 'pick' ? ':' + outcome.label : ''} gold ${item.gold}`, isPick)
        }
        expect(client.sent - before).toBe(ITEMS.length)
        expect(ctx.urls.every((u) => u === DECISION_URL)).toBe(true)
        expect(JSON.stringify(ctx.bodies[0])).toBe(JSON.stringify(buildDecisionBody(LABELS, ITEMS[0].state, info.model)))
        expect(picks).toBe(ITEMS.length)
        expect(correct).toBeGreaterThanOrEqual(2)
        rows.push({ id: 'D1.accuracy', kind: 'decision-leg', ok: true, note: `${correct}/${ITEMS.length} gold matches (MEASURED, not asserted beyond >=2)`, ms: 0, promptTokens: null, completionTokens: null, tokensPerSecond: null, reasoningChars: 0, answerChars: 0, finish: null })
    })

    it('D2 the request cap stops a run before it sends', async () => {
        const capped = createClient({ ...resolveConfig(process.env), maxRequests: 1 }, info.model)
        const first = await capped.post({ messages: [{ role: 'user', content: 'Reply with the word OK.' }], max_tokens: 1024, temperature: 0 })
        record('D2', 'spend-guard', first, 'first request allowed', first.ok)
        await expect(capped.post({ messages: [] })).rejects.toThrow(/request cap/)
    })
})
