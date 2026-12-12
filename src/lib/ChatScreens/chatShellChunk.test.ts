// The production ChatShell loader reports a failed load once per attempt and keeps nothing, so the next open retries.
import { describe, expect, test, vi } from 'vitest'

const box = vi.hoisted(() => ({ fail: true }))
vi.mock('../ChatShell/ChatShell.svelte', () => {
    if (box.fail) throw new Error('chunk 404')
    return { default: () => ({}) }
})
vi.mock('../../ts/alert', () => ({ alertError: vi.fn() }))

import { alertError } from '../../ts/alert'

describe('chatShellChunk reports a failed load', () => {
    test('two concurrent failing loads alert once', async () => {
        const { loadChatShell, peekChatShell } = await import('./chatShellChunk')
        const a = loadChatShell()
        const b = loadChatShell()
        await expect(a).rejects.toThrow()
        await expect(b).rejects.toThrow()
        await new Promise((r) => setTimeout(r, 10))
        expect(vi.mocked(alertError)).toHaveBeenCalledTimes(1)
        expect(peekChatShell()).toBeNull()
    })
})
