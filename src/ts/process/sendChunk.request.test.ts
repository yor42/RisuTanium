import { describe, expect, test, vi } from 'vitest'
import { createChunkLoader } from '../chunkLoader'

// The alert module is the helper's only production report target; the factory takes the report as an argument, so the
// module-level instance is never built from these rows.
vi.mock('../alert', () => ({ alertError: vi.fn() }))

import { createRequestCaller, type RequestModule } from './sendChunk'

type Caller = ReturnType<typeof createRequestCaller>
type CallArgs = Parameters<Caller>

const ARG = { formated: [{ role: 'user', content: 'hi' }], bias: {} } as unknown as CallArgs[0]
const SUCCESS = { type: 'success' as const, result: 'reply' }

function module(requestChatData = vi.fn(async () => SUCCESS)): Pick<RequestModule, 'requestChatData'> {
    return { requestChatData: requestChatData as unknown as RequestModule['requestChatData'] }
}

describe('createRequestCaller', () => {
    test('G a loaded chunk is called in the same turn and its result passes through', async () => {
        const spy = vi.fn(async () => SUCCESS)
        const loader = createChunkLoader(async () => module(spy))
        await loader.load()
        const report = vi.fn()

        const pending = createRequestCaller(loader, report)(ARG, 'submodel', null)

        expect(spy).toHaveBeenCalledTimes(1)
        expect(spy).toHaveBeenCalledWith(ARG, 'submodel', null)
        await expect(pending).resolves.toBe(SUCCESS)
        expect(report).not.toHaveBeenCalled()
    })

    test('G a cold chunk loads, then calls once with the same arguments', async () => {
        const spy = vi.fn(async () => SUCCESS)
        const loader = createChunkLoader(async () => module(spy))
        const signal = new AbortController().signal

        const result = await createRequestCaller(loader, vi.fn())(ARG, 'submodel', signal)

        expect(result).toBe(SUCCESS)
        expect(spy).toHaveBeenCalledTimes(1)
        expect(spy).toHaveBeenCalledWith(ARG, 'submodel', signal)
    })

    test('G two concurrent callers on one failed attempt both get the failure shape and one report', async () => {
        const spy = vi.fn(async () => SUCCESS)
        const thunk = vi.fn(async () => { throw new Error('chunk failed') })
        const report = vi.fn()
        const call = createRequestCaller(createChunkLoader<Pick<RequestModule, 'requestChatData'>>(thunk), report)

        const results = await Promise.all([call(ARG, 'submodel'), call(ARG, 'translate')])

        expect(results).toEqual([
            { type: 'fail', result: 'chunk failed' },
            { type: 'fail', result: 'chunk failed' },
        ])
        expect(report).toHaveBeenCalledTimes(1)
        expect(thunk).toHaveBeenCalledTimes(1)
        expect(spy).not.toHaveBeenCalled()
    })

    test('G a failed attempt is forgotten: the next call imports again', async () => {
        const spy = vi.fn(async () => SUCCESS)
        let attempts = 0
        const thunk = vi.fn(async () => {
            attempts++
            if (attempts === 1) throw new Error('chunk failed')
            return module(spy)
        })
        const report = vi.fn()
        const call = createRequestCaller(createChunkLoader(thunk), report)

        expect(await call(ARG, 'submodel')).toEqual({ type: 'fail', result: 'chunk failed' })
        expect(await call(ARG, 'submodel')).toBe(SUCCESS)

        expect(thunk).toHaveBeenCalledTimes(2)
        expect(spy).toHaveBeenCalledTimes(1)
        expect(report).toHaveBeenCalledTimes(1)
    })

    test('G a rejection of the request itself passes through unmapped and unreported', async () => {
        const boom = new Error('provider threw')
        const loader = createChunkLoader(async () => module(vi.fn(async () => { throw boom })))
        const report = vi.fn()
        const call = createRequestCaller(loader, report)

        await expect(call(ARG, 'submodel')).rejects.toBe(boom)
        await loader.load()
        await expect(call(ARG, 'submodel')).rejects.toBe(boom)
        expect(report).not.toHaveBeenCalled()
    })
})
