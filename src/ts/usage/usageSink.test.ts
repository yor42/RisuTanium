import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../stores.svelte', () => ({
    DBState: { db: {} as Record<string, unknown> },
}))
vi.mock('../tokenizer', () => ({
    ChatTokenizer: class {
        constructor(_a: number, _b: string) {}
        async tokenizeChat() { return 7 }
    },
    tokenize: vi.fn(async (text: string) => text?.length ?? 0),
}))

import { DBState } from '../stores.svelte'
import { beginUsageCapture, settleUsage, settleUsageFailure, type UsageCaptureArg, type UsageSinkEntry } from './usageCapture'
import { addUsage, emptyUsage, usedTokens } from '../process/utility/conversations/conversationUsage'

/**
 * The per-request usage sink and progress callback (#1266 S3). The sink receives what the ledger recorded: the reported
 * sum at settle, or the estimate once it resolves; never a failed attempt without a report. A sink that throws changes
 * neither the ledger nor the request's result. MOCKED: `stores.svelte` (a plain `DBState`) and the tokenizer; capture,
 * ledger and retention are real.
 */

let statics: Record<string, unknown>

beforeEach(() => {
    statics = { messages: 0 }
    ;(DBState as unknown as { db: Record<string, unknown> }).db = { statics }
})

const ledger = (): Record<string, unknown> => Object.fromEntries(
    Object.entries(statics).filter(([key]) => key.startsWith('u1|')).map(([key, value]) => [key.split('|').slice(2).join('|'), value]),
)

const USAGE = { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 }

function armed(extra: Partial<UsageCaptureArg> = {}): { arg: UsageCaptureArg, seen: UsageSinkEntry[] } {
    const seen: UsageSinkEntry[] = []
    const arg: UsageCaptureArg = { aiModel: 'gpt-4o', usagePurpose: 'utility', formated: [], usageSink: (entry) => { seen.push(entry) }, ...extra }
    beginUsageCapture(arg)
    return { arg, seen }
}

describe('usageSink', () => {
    test('(T18) the reported sum reaches the sink at settle, with the ledger key, and the ledger has it too', () => {
        const { arg, seen } = armed()
        arg.usageMeter?.report(USAGE)
        arg.usageMeter?.report({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })

        settleUsage(arg, 'model', { type: 'success', result: 'text' })

        expect(seen).toEqual([{ modelKey: 'gpt-4o', reported: { input: 11, output: 6, cacheRead: 2, cacheWrite: 1 }, estimated: null }])
        expect(ledger()['utility|i|gpt-4o']).toBe(11)
    })

    test('(T18) without reported usage the sink gets the estimate after it resolves (mutant: sink skipped on the estimate path)', async () => {
        const { arg, seen } = armed({ usageInputEstimate: 120 })

        settleUsage(arg, 'model', { type: 'success', result: 'a reply' })

        await vi.waitFor(() => expect(seen).toEqual([{ modelKey: 'gpt-4o', reported: null, estimated: { input: 120, output: 7 } }]))
        expect(ledger()['utility|ei|gpt-4o']).toBe(120)
    })

    test('(T18) a failed attempt with no report never reaches the sink; a thrown one with a report does', async () => {
        const failed = armed()
        settleUsage(failed.arg, 'model', { type: 'fail', result: 'boom' })
        const threw = armed()
        settleUsageFailure(threw.arg, 'model')
        await new Promise((resolve) => setTimeout(resolve, 5))
        expect(failed.seen).toEqual([])
        expect(threw.seen).toEqual([])

        const reportedThenThrew = armed()
        reportedThenThrew.arg.usageMeter?.report(USAGE)
        settleUsageFailure(reportedThenThrew.arg, 'model')
        expect(reportedThenThrew.seen).toHaveLength(1)
    })

    test('(T18) a sink that throws changes neither the ledger write nor the result', () => {
        const { arg } = armed({ usageSink: () => { throw new Error('sink broke') } })
        arg.usageMeter?.report(USAGE)
        const result = { type: 'success' as const, result: 'text' }

        const settled = settleUsage(arg, 'model', result)

        expect(settled).toBe(result)
        expect(ledger()['utility|i|gpt-4o']).toBe(10)
        expect(ledger()['utility|cr|gpt-4o']).toBe(2)
    })

    test('a request without a sink records as before', () => {
        const arg: UsageCaptureArg = { aiModel: 'gpt-4o', usagePurpose: 'utility' }
        beginUsageCapture(arg)
        arg.usageMeter?.report(USAGE)

        settleUsage(arg, 'model', { type: 'success', result: 'text' })

        expect(ledger()['utility|i|gpt-4o']).toBe(10)
    })

    test('(T18) cache kinds the sink reports count toward the conversation total', () => {
        const { arg, seen } = armed()
        arg.usageMeter?.report(USAGE)
        settleUsage(arg, 'model', { type: 'success', result: 'text' })

        expect(usedTokens(addUsage(emptyUsage(), seen[0]))).toBe(18)
    })
})

describe('usageProgress', () => {
    test('(T18) it is called with the running sum after each report and never throws into the provider', () => {
        const sums: Array<{ input: number, output: number, cacheRead: number, cacheWrite: number }> = []
        const arg: UsageCaptureArg = { aiModel: 'gpt-4o', usageProgress: (soFar) => { sums.push(soFar) } }
        const meter = beginUsageCapture(arg)

        meter.report({ input: 10, output: 5, cacheRead: 0, cacheWrite: 0 })
        meter.report({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })

        expect(sums).toEqual([
            { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
            { input: 11, output: 7, cacheRead: 3, cacheWrite: 4 },
        ])
        expect(meter.reported()).toEqual(sums[1])

        const throwing: UsageCaptureArg = { aiModel: 'gpt-4o', usageProgress: () => { throw new Error('progress broke') } }
        const second = beginUsageCapture(throwing)
        expect(() => second.report({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })).not.toThrow()
        expect(second.reported()).toEqual({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })
    })

    test('without a progress callback the meter is the plain meter', () => {
        const arg: UsageCaptureArg = { aiModel: 'gpt-4o' }
        const meter = beginUsageCapture(arg)

        meter.report({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })

        expect(meter.reported()).toEqual({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })
    })
})
