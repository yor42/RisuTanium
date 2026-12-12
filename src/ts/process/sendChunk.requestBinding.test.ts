// The production request caller reports a failed chunk load through alertError once per attempt, answers with the
// request's own fail shape, and keeps nothing, so the next call retries the import.
import { describe, expect, test, vi } from 'vitest'

const box = vi.hoisted(() => ({ loads: 0 }))
vi.mock('./request/request', () => {
    box.loads++
    throw new Error('chunk 404')
})
vi.mock('../alert', () => ({ alertError: vi.fn() }))

import { alertError } from '../alert'
import { peekRequestModule, requestChatDataLazy } from './sendChunk'

type CallArgs = Parameters<typeof requestChatDataLazy>
const ARG = { formated: [{ role: 'user', content: 'hi' }], bias: {} } as unknown as CallArgs[0]

describe('requestChatDataLazy', () => {
    test('two concurrent calls on a failing load alert once and both get the fail shape', async () => {
        const [a, b] = await Promise.all([requestChatDataLazy(ARG, 'model'), requestChatDataLazy(ARG, 'model')])
        expect(a.type).toBe('fail')
        expect(b.type).toBe('fail')
        expect(vi.mocked(alertError)).toHaveBeenCalledTimes(1)
        expect(peekRequestModule()).toBeNull()
    })
})