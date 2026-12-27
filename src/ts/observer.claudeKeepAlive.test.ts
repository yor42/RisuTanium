// @vitest-environment jsdom
/** The cache keep-alive of a Claude request repeats that request, so it needs the same route and a reply globalFetch can read. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const globalFetch = vi.hoisted(() => vi.fn(async (_url: string, _arg: Record<string, unknown>) => ({ ok: true, status: 200, data: {}, headers: {} })))
vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch }))

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

test('the repeated request leaves without an Origin header and is not streamed', async () => {
    const { registerClaudeObserver } = await import('./observer.svelte')
    const body = { model: 'm', stream: true, max_tokens: 4000, messages: [] }
    registerClaudeObserver({ url: 'https://api.example.invalid/v1/messages', body, headers: { 'x-api-key': 'k' } })
    await vi.advanceTimersByTimeAsync(1000 * 60 * 5)
    expect(globalFetch).toHaveBeenCalledTimes(1)
    expect(globalFetch.mock.calls[0][1]).toEqual({
        body: { model: 'm', max_tokens: 10, messages: [] },
        headers: { 'x-api-key': 'k' },
        method: 'POST',
        withoutOrigin: true,
    })
    expect(body.stream).toBe(true)
})
