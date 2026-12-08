// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { PREWARM_MAX_TEXTS, PREWARM_SLICE_MS, startTokenPrewarm, type PrewarmDeps, type WarmOutcome } from './tokenizerPrewarm'

function harness(outcome: (text: string) => WarmOutcome = () => 'miss', costMs = 1) {
    let clock = 0
    const idle: Array<() => void> = []
    const warmed: string[] = []
    const deps: PrewarmDeps = {
        whenIdle: cb => { idle.push(cb) },
        now: () => clock,
        warm: async text => { warmed.push(text); clock += costMs; return outcome(text) },
    }
    const flush = async () => {
        while (idle.length > 0) {
            idle.shift()!()
            await Promise.resolve(); await Promise.resolve(); await new Promise(r => setTimeout(r, 0))
        }
    }
    return { deps, idle, warmed, flush, tick: () => clock }
}

describe('startTokenPrewarm', () => {
    test('does nothing until the page is idle, then counts in bounded slices', async () => {
        const h = harness()
        const texts = Array.from({ length: 30 }, (_, i) => `m${i}`)
        const run = startTokenPrewarm(texts, h.deps)
        expect(h.warmed).toEqual([])
        h.idle.shift()!()
        await new Promise(r => setTimeout(r, 0))
        expect(h.warmed.length).toBe(PREWARM_SLICE_MS)
        expect(h.idle.length).toBe(1)
        await h.flush()
        expect((await run.done).counted).toBe(30)
        expect(h.warmed[0]).toBe('m0')
    })

    test('cancel stops further slices', async () => {
        const h = harness()
        const run = startTokenPrewarm(Array.from({ length: 50 }, (_, i) => `m${i}`), h.deps)
        h.idle.shift()!()
        await new Promise(r => setTimeout(r, 0))
        const counted = h.warmed.length
        run.cancel()
        await h.flush()
        expect(h.warmed.length).toBe(counted)
        expect((await run.done).cancelled).toBe(true)
    })

    test('a skipped configuration ends the run without counting the rest', async () => {
        const h = harness(() => 'skipped')
        const run = startTokenPrewarm(['a', 'b', 'c'], h.deps)
        await h.flush()
        expect(h.warmed).toEqual(['a'])
        expect((await run.done).skipped).toBe(true)
    })

    test('empty texts are dropped and the queue is capped', async () => {
        const h = harness(() => 'hit', 0)
        const run = startTokenPrewarm(['', ...Array.from({ length: PREWARM_MAX_TEXTS + 50 }, (_, i) => `t${i}`)], h.deps)
        await h.flush()
        const stats = await run.done
        expect(stats.counted).toBe(PREWARM_MAX_TEXTS)
        expect(stats.hits).toBe(PREWARM_MAX_TEXTS)
    })

    test('a failing warm ends the run quietly', async () => {
        const h = harness()
        h.deps.warm = async () => { throw new Error('load failed') }
        const run = startTokenPrewarm(['a'], h.deps)
        await h.flush()
        expect((await run.done).counted).toBe(0)
    })
})
