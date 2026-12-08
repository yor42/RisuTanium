import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../stores.svelte', () => ({
    DBState: { db: {} as Record<string, unknown> },
}))
vi.mock('../tokenizer', () => ({
    ChatTokenizer: class {
        constructor(_a: number, _b: string) {}
        async tokenizeChat() { return 7 }
    },
    tokenize: vi.fn(async (s: string) => s?.length ?? 0),
}))

import { recordUsage } from './usageLedger'
import type { requestDataResponse } from '../process/request/request'
import type { UsageEntry, UsagePurpose } from './usageTypes'

/**
 * The daily family on the record path: every settled attempt that `recordUsage` counts is counted once more under
 * `u2|<local day>|<purpose>|<counter>`, by the same call, with the same instant.
 *
 * Labels: R1 is a regression reproducer (a record path that writes no `u2` key fails on `u2|2026-06-15|chat|n`); the
 * G- rows are guards for the rules the daily family introduces, each backed by a scratch mutant.
 *
 * MOCKED: `stores.svelte` (a plain `DBState`) and the tokenizer. The capture module, both ledgers and the retention gate
 * are real. The gate holds a month in module state, so each test imports `usageCapture` from a fresh module graph; the
 * `DBState` it reads is the one mocked above, imported dynamically from the same graph.
 */

type Capture = typeof import('./usageCapture')
let capture: Capture
let state: { db: Record<string, unknown> }

async function load(): Promise<void> {
    vi.resetModules()
    state = (await import('../stores.svelte')).DBState as unknown as { db: Record<string, unknown> }
    capture = await import('./usageCapture')
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0))
    await load()
})

afterEach(() => {
    vi.useRealTimers()
    vi.doUnmock('./usageRetention')
})

type Report = { input: number, output: number, cacheRead: number, cacheWrite: number }
const REPORT: Report = { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 }

interface SettleOptions {
    purpose?: UsagePurpose
    model?: string
    report?: Report | null
    sink?: (entry: unknown) => void
}

/** Settles one 'success' attempt with the given reported usage, or with none (an estimate follows). */
function settle(options: SettleOptions = {}): void {
    const arg: Parameters<Capture['beginUsageCapture']>[0] = { aiModel: options.model ?? 'gpt-test', formated: [], mainSend: options.purpose === undefined }
    if (options.purpose !== undefined) {
        arg.usagePurpose = options.purpose
    }
    if (options.sink) {
        arg.usageSink = options.sink
    }
    const meter = capture.beginUsageCapture(arg)
    if (options.report !== null) {
        meter.report(options.report ?? REPORT)
    }
    capture.settleUsage(arg, 'model', { type: 'success', result: 'xy' })
}

const staticsOf = (): Record<string, unknown> => state.db.statics as Record<string, unknown>
const keysWith = (prefix: string): string[] => Object.keys(staticsOf()).filter((key) => key.startsWith(prefix))
const dailyEntries = (): Record<string, unknown> => Object.fromEntries(keysWith('u2|').map((key) => [key, staticsOf()[key]]))

/** The keys one reported chat attempt writes on 2026-06-15: the shape every other fixture of the family is pinned to. */
const PINNED_DAY_KEYS: Record<string, number> = {
    'u2|2026-06-15|chat|n': 1,
    'u2|2026-06-15|chat|i': 10,
    'u2|2026-06-15|chat|o': 5,
    'u2|2026-06-15|chat|cr': 2,
    'u2|2026-06-15|chat|cw': 1,
}

const earlier: UsageEntry = { modelKey: 'm1', purpose: 'chat', reported: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, estimated: null }

describe('the record path writes the daily family', () => {
    test('R1 reproducer: an RP send on 2026-06-15 writes the day keys equal to the u1 counters, and base-shaped statics keep their keys', () => {
        const statics: Record<string, unknown> = { messages: 4, imports: 1 }
        recordUsage(statics, earlier, new Date(2026, 4, 3))
        const oldKeys = { ...statics }
        state.db = { statics }

        settle()

        expect(staticsOf()['u2|2026-06-15|chat|n']).toBe(1)
        expect(staticsOf()['u2|2026-06-15|chat|i']).toBe(10)
        expect(staticsOf()['u2|2026-06-15|chat|o']).toBe(5)
        for (const [key, value] of Object.entries(oldKeys)) {
            expect(staticsOf()[key], key).toBe(value)
        }
        expect(staticsOf()['u1|2026-06|chat|n|gpt-test']).toBe(1)
        expect(staticsOf()['u1|2026-06|chat|i|gpt-test']).toBe(10)

        settle()
        expect(staticsOf()['u2|2026-06-15|chat|n']).toBe(2)
        expect(staticsOf()['u2|2026-06-15|chat|i']).toBe(20)
    })

    test('G-PIN a reported attempt writes exactly the pinned day keys, and a zero counter writes none', () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        settle()
        expect(dailyEntries()).toEqual(PINNED_DAY_KEYS)

        state.db = { statics: { messages: 0, imports: 0 } }
        settle({ report: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 } })
        expect(dailyEntries()).toEqual({ 'u2|2026-06-15|chat|n': 1, 'u2|2026-06-15|chat|i': 10, 'u2|2026-06-15|chat|o': 5 })
    })

    test('G-PIN an estimated attempt writes eo under the same day, and never i and o', async () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        settle({ report: null })
        await vi.waitFor(() => expect(keysWith('u2|').length).toBeGreaterThan(0))
        expect(dailyEntries()).toEqual({ 'u2|2026-06-15|chat|n': 1, 'u2|2026-06-15|chat|eo': 2 })
    })

    test('the day is the local day of the instant the record is made', () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        vi.setSystemTime(new Date(2026, 5, 30, 23, 59, 30))
        settle()
        vi.setSystemTime(new Date(2026, 6, 1, 0, 0, 30))
        settle()
        expect(staticsOf()['u2|2026-06-30|chat|n']).toBe(1)
        expect(staticsOf()['u2|2026-07-01|chat|n']).toBe(1)
        expect(staticsOf()['u1|2026-06|chat|n|gpt-test']).toBe(1)
        expect(staticsOf()['u1|2026-07|chat|n|gpt-test']).toBe(1)
    })
})

describe('one settle adds one record to each family (G-ONCE)', () => {
    test('a stream read to its end, cancelled afterwards, counts once; a sink does not add a second count', async () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        const sink = vi.fn()
        const arg: Parameters<Capture['beginUsageCapture']>[0] = { aiModel: 'gpt-test', formated: [], mainSend: true, usageSink: sink }
        const meter = capture.beginUsageCapture(arg)
        meter.report(REPORT)
        const inner = new ReadableStream({
            start(controller) {
                controller.enqueue({ '0': 'a' })
                controller.enqueue({ '0': 'ab' })
                controller.close()
            },
        })
        const wrapped = capture.settleUsage(arg, 'model', { type: 'streaming', result: inner } as unknown as requestDataResponse)
        const reader = (wrapped as unknown as { result: ReadableStream }).result.getReader()
        while (!(await reader.read()).done) { /* drain */ }
        await reader.cancel().catch(() => {})

        expect(dailyEntries()).toEqual(PINNED_DAY_KEYS)
        expect(staticsOf()['u1|2026-06|chat|n|gpt-test']).toBe(1)
        expect(sink).toHaveBeenCalledTimes(1)
    })

    test('an attempt with a sink and one without both add exactly one n', () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        settle({ sink: () => {} })
        expect(staticsOf()['u2|2026-06-15|chat|n']).toBe(1)
        settle()
        expect(staticsOf()['u2|2026-06-15|chat|n']).toBe(2)
        settle({ sink: () => { throw new Error('sink failed') } })
        expect(staticsOf()['u2|2026-06-15|chat|n']).toBe(3)
    })

    test('a failure without usage writes nothing; a failure with reported usage is counted once; a preview is never counted', async () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        const failArg: Parameters<Capture['beginUsageCapture']>[0] = { aiModel: 'gpt-test', formated: [], mainSend: true }
        capture.beginUsageCapture(failArg)
        capture.settleUsage(failArg, 'model', { type: 'fail', result: 'boom' } as requestDataResponse)
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(keysWith('u2|')).toEqual([])
        expect(keysWith('u1|')).toEqual([])

        const usedArg: Parameters<Capture['beginUsageCapture']>[0] = { aiModel: 'gpt-test', formated: [], mainSend: true }
        capture.beginUsageCapture(usedArg).report(REPORT)
        capture.settleUsage(usedArg, 'model', { type: 'fail', result: 'boom' } as requestDataResponse)
        expect(dailyEntries()).toEqual(PINNED_DAY_KEYS)

        const previewArg: Parameters<Capture['beginUsageCapture']>[0] = { aiModel: 'gpt-test', formated: [], mainSend: true, previewBody: true }
        capture.beginUsageCapture(previewArg).report(REPORT)
        capture.settleUsage(previewArg, 'model', { type: 'success', result: 'x' })
        expect(dailyEntries()).toEqual(PINNED_DAY_KEYS)
    })

    test('a reply recovered from a native record is a chat attempt on its day, counted once', () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        const meter = capture.beginUsageCapture({})
        meter.report(REPORT)
        capture.settleRecoveredUsage({ modelKey: 'gpt-4o', inputEstimate: 120 }, meter, 'finished', 'a reply')
        expect(dailyEntries()).toEqual(PINNED_DAY_KEYS)
        expect(staticsOf()['u1|2026-06|chat|n|gpt-4o']).toBe(1)
    })

    test('a throw inside recordUsage leaves neither family written', () => {
        const target: Record<string, unknown> = { messages: 0, imports: 0 }
        state.db = {
            statics: new Proxy(target, {
                set(object, key, value) {
                    if (typeof key === 'string' && key.startsWith('u1|')) {
                        throw new Error('u1 write refused')
                    }
                    return Reflect.set(object, key, value)
                },
            }),
        }
        expect(() => settle()).not.toThrow()
        expect(Object.keys(target).filter((key) => key.startsWith('u1|') || key.startsWith('u2|'))).toEqual([])
    })

    test('a throw in retention leaves neither family written', async () => {
        vi.doMock('./usageRetention', () => ({
            applyUsageRetention: () => { throw new Error('retention failed') },
            resetUsageRetentionGate: () => {},
        }))
        await load()
        state.db = { statics: { messages: 0, imports: 0 } }
        expect(() => settle()).not.toThrow()
        expect(keysWith('u1|')).toEqual([])
        expect(keysWith('u2|')).toEqual([])
    })
})

describe('the two families agree (G-PARITY)', () => {
    test('over 20 mixed settles every counter has the same total in u1 and u2, per purpose, and nothing leaves the closed set', async () => {
        state.db = { statics: { messages: 0, imports: 0 } }
        const purposes: (UsagePurpose | undefined)[] = [undefined, 'utility', 'memory', 'emotion', 'hybrid', 'plugin', 'submodel', 'translate', 'otherAx']
        let estimates = 0
        for (let i = 0; i < 20; i++) {
            vi.setSystemTime(new Date(2026, 5, 10 + (i % 6), 8 + (i % 5), 0, 0))
            const estimated = i % 4 === 3
            settle({
                purpose: purposes[i % purposes.length],
                model: `model-${i % 3}`,
                report: estimated ? null : { input: 3 + i, output: i % 7, cacheRead: i % 3 === 0 ? 0 : i, cacheWrite: i % 5 === 0 ? 1 : 0 },
            })
            if (estimated) {
                estimates++
            }
        }
        await vi.waitFor(() => {
            const total = keysWith('u1|2026-06|').filter((key) => key.split('|')[3] === 'n').reduce((sum, key) => sum + Number(staticsOf()[key]), 0)
            expect(total).toBe(20)
        })
        expect(estimates).toBeGreaterThan(0)

        const sums = (prefix: string, purposeSlot: number, counterSlot: number): Record<string, number> => {
            const out: Record<string, number> = {}
            for (const key of keysWith(prefix)) {
                const parts = key.split('|')
                const name = `${parts[purposeSlot]}|${parts[counterSlot]}`
                out[name] = (out[name] ?? 0) + Number(staticsOf()[key])
            }
            return out
        }
        const u1 = sums('u1|2026-06|', 2, 3)
        const u2 = sums('u2|2026-06-', 2, 3)
        expect(Object.keys(u2).length).toBeGreaterThan(5)
        expect(u2).toEqual(u1)
        for (const key of keysWith('u2|')) {
            expect(key.split('|')).toHaveLength(4)
            const value = staticsOf()[key]
            expect(typeof value === 'number' && Number.isInteger(value) && value > 0, key).toBe(true)
        }
    })
})
