import { beforeEach, describe, expect, test, vi } from 'vitest'

const tk = vi.hoisted(() => ({
    chat: vi.fn(async () => 7),
    tokenize: vi.fn(async (text: string) => text.length + 1000),
    encode: vi.fn(async (text: string, _type: string) => new Array<number>(text.length).fill(0)),
}))

vi.mock('../stores.svelte', () => ({
    DBState: { db: {} as Record<string, unknown> },
}))
vi.mock('../tokenizer', () => ({
    ChatTokenizer: class {
        constructor(_a: number, _b: string) {}
        async tokenizeChat() { return tk.chat() }
    },
    tokenize: tk.tokenize,
    encodeWithTokenizer: tk.encode,
}))

import { DBState } from '../stores.svelte'
import { beginUsageCapture, settleUsage, usageModelKey, type UsageCaptureArg, type UsageSinkEntry } from './usageCapture'

/**
 * The fallback usage estimate of a pinned request (MGR-R8, MGR-R12): with `usageLocalOnly` the input and output counts use
 * the bundled `tik` tokenizer and never the global tokenizer, which can post the text to the global Google account; the
 * ledger label of a pinned proxy carries its own request model. MOCKED: `stores.svelte` and the tokenizer (spies tell the two
 * counting paths apart); capture, ledger and sink are real. RR = regression reproducer, CG = compatibility guard.
 */

beforeEach(() => {
    tk.chat.mockClear()
    tk.tokenize.mockClear()
    tk.encode.mockClear()
    ;(DBState as unknown as { db: Record<string, unknown> }).db = { statics: { messages: 0 }, customProxyRequestModel: 'm-global' }
})

function armed(extra: Partial<UsageCaptureArg>): { arg: UsageCaptureArg, seen: UsageSinkEntry[] } {
    const seen: UsageSinkEntry[] = []
    const arg: UsageCaptureArg = { aiModel: 'reverse_proxy', usagePurpose: 'utility', usageSink: (entry) => { seen.push(entry) }, ...extra }
    beginUsageCapture(arg)
    return { arg, seen }
}

describe('a local-only attempt never reaches the global tokenizer', () => {
    test('T2.26 (RR): with no reported usage and no input estimate, input and output are counted by tik alone', async () => {
        const { arg, seen } = armed({
            usageLocalOnly: true,
            formated: [{ role: 'user', content: 'abcde' }, { role: 'assistant', content: 'xy' }],
        })

        settleUsage(arg, 'model', { type: 'success', result: 'reply!' })

        await vi.waitFor(() => expect(seen).toHaveLength(1))
        expect(seen[0].estimated).toEqual({ input: (5 + 4) + (2 + 4), output: 6 })
        expect(tk.chat).not.toHaveBeenCalled()
        expect(tk.tokenize).not.toHaveBeenCalled()
        expect(tk.encode.mock.calls.map((call) => call[1])).toEqual(['tik', 'tik', 'tik'])
    })

    test('T2.26 (RR): a supplied input estimate is kept and only the output is counted, still by tik', async () => {
        const { arg, seen } = armed({ usageLocalOnly: true, usageInputEstimate: 120 })

        settleUsage(arg, 'model', { type: 'success', result: 'abc' })

        await vi.waitFor(() => expect(seen).toHaveLength(1))
        expect(seen[0].estimated).toEqual({ input: 120, output: 3 })
        expect(tk.tokenize).not.toHaveBeenCalled()
        expect(tk.encode).toHaveBeenCalledTimes(1)
    })

    test('T2.26b (CG): an attempt without the flag uses the global tokenizer for both counts and never tik', async () => {
        const { arg, seen } = armed({ formated: [{ role: 'user', content: 'abcde' }] })

        settleUsage(arg, 'model', { type: 'success', result: 'reply!' })

        await vi.waitFor(() => expect(seen).toHaveLength(1))
        expect(seen[0].estimated).toEqual({ input: 7, output: 1006 })
        expect(tk.chat).toHaveBeenCalledTimes(1)
        expect(tk.tokenize).toHaveBeenCalledTimes(1)
        expect(tk.encode).not.toHaveBeenCalled()
    })

    test('T2.26c (CG): an empty reply counts no output and calls no tokenizer for it', async () => {
        const { arg, seen } = armed({ usageLocalOnly: true, usageInputEstimate: 5 })

        settleUsage(arg, 'model', { type: 'success', result: '' })

        await vi.waitFor(() => expect(seen).toHaveLength(1))
        expect(seen[0].estimated).toEqual({ input: 5, output: 0 })
        expect(tk.encode).not.toHaveBeenCalled()
        expect(tk.tokenize).not.toHaveBeenCalled()
    })
})

describe('the ledger label of a pinned proxy', () => {
    test('T2.26c (RR): the sink entry carries reverse_proxy> and the request model the pin sends', () => {
        const { arg, seen } = armed({ usageRequestModel: 'm-b' })
        arg.usageMeter?.report({ input: 3, output: 2, cacheRead: 0, cacheWrite: 0 })

        settleUsage(arg, 'model', { type: 'success', result: 'text' })

        expect(seen).toHaveLength(1)
        expect(seen[0].modelKey).toBe('reverse_proxy>m-b')
    })

    test('T2.26c (CG): without a pinned request model the label is the global proxy request model', () => {
        const { arg, seen } = armed({})
        arg.usageMeter?.report({ input: 3, output: 2, cacheRead: 0, cacheWrite: 0 })

        settleUsage(arg, 'model', { type: 'success', result: 'text' })

        expect(seen[0].modelKey).toBe('reverse_proxy>m-global')
    })

    test('T2.26c (CG): usageModelKey ignores a request model for any other model id', () => {
        expect(usageModelKey('gpt-4o', {}, 'm-b')).toBe('gpt-4o')
        expect(usageModelKey('reverse_proxy', { customProxyRequestModel: 'g' }, 'm-b')).toBe('reverse_proxy>m-b')
    })
})

describe('a local-only reply with tool rounds', () => {
    test('every request is counted by tik alone', async () => {
        const { arg, seen } = armed({ usageLocalOnly: true, liveRunStream: true, formated: [{ role: 'user', content: 'abcde' }] })
        arg.usageMeter!.trail!.noteToolRound('out')
        arg.usageMeter!.trail!.noteFollowUp(['answer'], 4)

        settleUsage(arg, 'model', { type: 'success', result: 'abc\nlast' })

        await vi.waitFor(() => expect(seen).toHaveLength(1))
        expect(seen[0]).toMatchObject({ estimated: { input: 9 + (9 + 3 + 6), output: 3 + 4 }, firstPrompt: 9 })
        expect(tk.chat).not.toHaveBeenCalled()
        expect(tk.tokenize).not.toHaveBeenCalled()
    })
})
