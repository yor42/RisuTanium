// @vitest-environment happy-dom

/**
 * The page side of the read-only `liveRuns` call against a fake channel; a passing test says nothing about the native bridge.
 * The mutants "ids not checked as an array of strings" and "a not-ok reply read as ok" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHostChannelFake, type HostChannelFake } from './hostChannelFake'
import { connectHostBridge } from './hostBridge'
import { schedLiveRuns } from './schedHost'

let fake: HostChannelFake

function answer(reply: Record<string, unknown>): void {
    const sent = fake.postedTo('sched', 'liveRuns')
    const id = sent[sent.length - 1].id
    fake.deliver(JSON.stringify({ id, method: 'sched.liveRuns', ...reply }))
}

beforeEach(() => {
    vi.useFakeTimers()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
})

afterEach(() => {
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('schedLiveRuns', () => {
    test('it sends liveRuns without arguments and reads the ids', async () => {
        const pending = schedLiveRuns()
        const sent = fake.postedTo('sched', 'liveRuns')
        expect(sent).toHaveLength(1)
        expect(sent[0].args).toEqual([])
        expect(typeof sent[0].id).toBe('number')

        answer({ ok: true, ids: ['s1', 's2'] })

        await expect(pending).resolves.toEqual({ kind: 'ok', value: ['s1', 's2'] })
    })

    test('an empty list is a valid answer', async () => {
        const pending = schedLiveRuns()
        answer({ ok: true, ids: [] })
        await expect(pending).resolves.toEqual({ kind: 'ok', value: [] })
    })

    test('a reply whose ids are missing, not an array or not all strings is refused as other', async () => {
        for (const reply of [{ ok: true }, { ok: true, ids: 's1' }, { ok: true, ids: ['s1', 2] }, { ok: true, ids: [null] }]) {
            const pending = schedLiveRuns()
            answer(reply)
            await expect(pending).resolves.toEqual({ kind: 'refused', code: 'other' })
        }
    })

    test('a refusal carries the host code and never ids', async () => {
        const pending = schedLiveRuns()
        answer({ ok: false, code: 'other', ids: ['s1'] })
        await expect(pending).resolves.toEqual({ kind: 'refused', code: 'other' })
    })

    test('without a channel the answer is unavailable and nothing is sent', async () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(schedLiveRuns()).resolves.toEqual({ kind: 'unavailable' })
    })
})
