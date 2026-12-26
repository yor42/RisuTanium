// @vitest-environment jsdom

/** The server programs setting as page state: `absent` until known, and no read off a Node page. */
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ nodeCaps: vi.fn() }))

vi.mock('src/ts/storage/nodeStorage', () => ({ nodeCaps: h.nodeCaps, nodeServerAuthHeader: async () => 'auth' }))

import { createNodeProgramStateView } from '../nodeProgramState.svelte'

afterEach(() => {
    Reflect.deleteProperty(globalThis, '__NODE__')
    h.nodeCaps.mockReset()
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('createNodeProgramStateView', () => {
    test('off a Node page it stays absent and reads nothing', async () => {
        const view = createNodeProgramStateView()
        await settle()
        expect(view.current).toBe('absent')
        expect(h.nodeCaps).not.toHaveBeenCalled()
    })

    test.each(['on', 'off'] as const)('on a Node page it is absent until the answer, then %s', async (answer) => {
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        h.nodeCaps.mockResolvedValue({ ok: true, mcpPrograms: answer })
        const view = createNodeProgramStateView()
        expect(view.current).toBe('absent')
        await vi.waitFor(() => expect(view.current).toBe(answer))
        flushSync()
    })

    test('a read that rejects leaves it absent', async () => {
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        h.nodeCaps.mockRejectedValue(new Error('no caps'))
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const view = createNodeProgramStateView()
        await settle()
        await settle()
        expect(view.current).toBe('absent')
        vi.restoreAllMocks()
    })
})
