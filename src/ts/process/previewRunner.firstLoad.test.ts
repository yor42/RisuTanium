import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const harness = vi.hoisted(() => ({
    cancel: null as null | (() => void),
    sendChat: vi.fn(async (..._args: unknown[]) => true),
    thunk: null as null | (() => Promise<unknown>),
    reset: () => {},
}))

vi.mock('./sendChunk', async () => {
    const { createChunkLoader } = await import('../chunkLoader')
    type Module = { sendChat: (...args: unknown[]) => Promise<boolean> }
    const make = () => createChunkLoader<Module>(() => harness.thunk!() as Promise<Module>)
    let loader = make()
    harness.reset = () => { loader = make() }
    return {
        loadSendModule: (report?: (error: unknown) => void) => loader.load(report),
        peekSendModule: () => loader.peek(),
    }
})
vi.mock('../alert', () => ({
    alertClear: vi.fn(),
    alertMd: vi.fn(),
    alertWait: vi.fn((_message: string, cancel: () => void) => {
        harness.cancel = cancel
        return { type: 'wait', msg: '' }
    }),
}))
vi.mock('../stores.svelte', () => ({ alertStore: writable({ type: 'none', msg: '' }) }))
vi.mock('../alertPrompts', () => ({ alertIdle: vi.fn(), promptWaiting: vi.fn(() => false) }))
vi.mock('../alertTask.svelte', () => ({ taskShown: vi.fn(() => false) }))
vi.mock('./sendAdmission', () => ({ selectedChatKey: vi.fn(() => null), starterRefusalIn: vi.fn(() => null) }))
vi.mock('./previewSelectionWatch.svelte', () => ({ watchSelectedChat: vi.fn(() => () => {}) }))

import { alertClear } from '../alert'
import { runPreview } from './previewRunner'

beforeEach(() => {
    harness.reset()
    harness.cancel = null
    harness.sendChat.mockClear()
    vi.mocked(alertClear).mockClear()
})

// Compatibility guards: base has no load before the preview's send, so neither row can fail on it.
describe('the first preview with the send module not loaded', () => {
    test('a Cancel of the wait notice during the load never reaches sendChat', async () => {
        let resolve!: () => void
        harness.thunk = () => new Promise((res) => { resolve = () => res({ sendChat: harness.sendChat }) })
        const run = runPreview({ preview: true }, () => 'rendered')
        await Promise.resolve()
        expect(harness.cancel).not.toBeNull()
        harness.cancel!()
        resolve()
        await expect(run).resolves.toBeUndefined()
        expect(harness.sendChat).not.toHaveBeenCalled()
    })

    test('without a Cancel, the preview sends once the module has loaded', async () => {
        harness.thunk = async () => ({ sendChat: harness.sendChat })
        await runPreview({ preview: true }, () => 'rendered')
        expect(harness.sendChat).toHaveBeenCalledTimes(1)
    })

    test('a rejected load rethrows and never sends', async () => {
        harness.thunk = async () => { throw new Error('chunk 404') }
        await expect(runPreview({ preview: true }, () => 'rendered')).rejects.toThrow('chunk 404')
        expect(harness.sendChat).not.toHaveBeenCalled()
    })
})
