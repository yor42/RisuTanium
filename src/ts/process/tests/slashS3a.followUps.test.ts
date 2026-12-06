// @vitest-environment happy-dom

/**
 * Slash stage S3a, the follow-up queue and the release notification it listens to: one waiting slot per chat,
 * the drain's refusal re-check, the notification points of `generationOwnership` and its listener rules.
 *
 * `generationOwnership`, `sendAdmission` and the queue are REAL; the composer actions the drain calls, the shell
 * source and the selection reader are fakes, so this file proves when the drain calls them and with what, not
 * what a reroll does. The order against the reply notice of a real send is pinned in
 * slashS3a.composer.svelte.test.ts.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const toastMock = vi.hoisted(() => vi.fn())
const regenerateMock = vi.hoisted(() => vi.fn(async (_source: unknown) => {}))
const continueMock = vi.hoisted(() => vi.fn(async (_source: unknown) => {}))
const selectionBox = vi.hoisted(() => ({ owner: null as null | { chats: { id: string }[], chatPage: number } }))

vi.mock(import('../../alert'), () => ({
    alertToast: toastMock,
}) as unknown as typeof import('../../alert'))
vi.mock(import('../../stores.svelte'), () => ({
    DBState: { db: { characters: [] } },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../composerActions.svelte'), () => ({
    regenerateNewest: regenerateMock,
    sendContinue: continueMock,
}) as unknown as typeof import('../composerActions.svelte'))
vi.mock(import('../../chatShell/sendFailure.svelte'), () => ({
    shellGenerationSource: (closeMenu: () => void) => ({ closeMenu, tag: 'shell' }),
}) as unknown as typeof import('../../chatShell/sendFailure.svelte'))
vi.mock(import('../../chatShell/chatOpen'), () => ({
    selectedLiveOwner: () => selectionBox.owner,
}) as unknown as typeof import('../../chatShell/chatOpen'))

import { drainFollowUp, hasFollowUp, postFollowUp, resetFollowUpsForTests } from '../commandFollowUps'
import { composerWindowFor, notifyChatReleased, onChatReleased, openComposerWindow, resetComposerWindowsForTests } from '../generationOwnership.svelte'
import { activeUnits } from '../activeUnits'
import { clearRunningSends, simulateRunningSend } from './activeUnits.test-helpers'

const key = { chaId: 'char-a', chatId: 'chat-a' }

async function flushMicrotasks(): Promise<void> {
    await Promise.resolve()
    await Promise.resolve()
}

beforeEach(() => {
    toastMock.mockClear()
    regenerateMock.mockClear()
    continueMock.mockClear()
    selectionBox.owner = { chats: [{ id: 'chat-a' }], chatPage: 0 }
    resetFollowUpsForTests()
    resetComposerWindowsForTests()
    clearRunningSends()
})

afterEach(() => {
    resetFollowUpsForTests()
    resetComposerWindowsForTests()
    clearRunningSends()
})

describe('the waiting slot', () => {
    test('reproducer: one slot per chat; the second post is dropped with a notice', async () => {
        expect(await postFollowUp(key, { action: 'reroll', source: 'user' })).toBe(true)
        expect(await postFollowUp(key, { action: 'continue', source: 'user' })).toBe(false)
        expect(hasFollowUp(key)).toBe(true)
        expect(toastMock).toHaveBeenCalledTimes(1)
        drainFollowUp(key)
        expect(regenerateMock).toHaveBeenCalledTimes(1)
        expect(continueMock).not.toHaveBeenCalled()
    })

    test('reproducer F4: a post whose line was stopped while the modules loaded parks nothing', async () => {
        const controller = new AbortController()
        const posting = postFollowUp(key, { action: 'reroll', source: 'user' }, controller.signal)
        controller.abort()
        expect(await posting).toBe(false)
        expect(hasFollowUp(key)).toBe(false)
    })

    test('reproducer: another chat has its own slot', async () => {
        expect(await postFollowUp(key, { action: 'reroll', source: 'user' })).toBe(true)
        expect(await postFollowUp({ chaId: 'char-a', chatId: 'chat-b' }, { action: 'reroll', source: 'user' })).toBe(true)
        expect(toastMock).not.toHaveBeenCalled()
    })

    test('guard: draining a chat with no slot calls nothing', () => {
        drainFollowUp(key)
        expect(regenerateMock).not.toHaveBeenCalled()
        expect(continueMock).not.toHaveBeenCalled()
    })
})

describe('drainFollowUp', () => {
    test('reproducer: a unit holding the chat keeps the slot; the next free drain runs it once', async () => {
        await postFollowUp(key, { action: 'reroll', source: 'user' })
        simulateRunningSend(key)
        drainFollowUp(key)
        expect(regenerateMock).not.toHaveBeenCalled()
        expect(hasFollowUp(key)).toBe(true)

        clearRunningSends()
        drainFollowUp(key)
        drainFollowUp(key)
        expect(regenerateMock).toHaveBeenCalledTimes(1)
        expect(hasFollowUp(key)).toBe(false)
    })

    test('reproducer: an open composer window keeps the slot', async () => {
        await postFollowUp(key, { action: 'continue', source: 'user' })
        const window = openComposerWindow(key)
        drainFollowUp(key)
        expect(continueMock).not.toHaveBeenCalled()
        expect(hasFollowUp(key)).toBe(true)
        window.close()
        await flushMicrotasks()
        expect(continueMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer: a chat that is not the shown one drops the slot with a notice', async () => {
        await postFollowUp(key, { action: 'reroll', source: 'user' })
        selectionBox.owner = { chats: [{ id: 'chat-a' }, { id: 'chat-other' }], chatPage: 1 }
        drainFollowUp(key)
        expect(regenerateMock).not.toHaveBeenCalled()
        expect(hasFollowUp(key)).toBe(false)
        expect(toastMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer: an owner that is not selected drops the slot with a notice', async () => {
        await postFollowUp(key, { action: 'reroll', source: 'user' })
        selectionBox.owner = null
        drainFollowUp(key)
        expect(regenerateMock).not.toHaveBeenCalled()
        expect(toastMock).toHaveBeenCalledTimes(1)
    })

    test('reproducer: the action runs with the shell source and the follow-up is untracked (no window of its own is held)', async () => {
        await postFollowUp(key, { action: 'reroll', source: 'user' })
        drainFollowUp(key)
        expect(regenerateMock.mock.calls[0][0]).toMatchObject({ tag: 'shell' })
        expect(composerWindowFor(key)).toBe(false)
        expect(activeUnits.has(key)).toBe(false)
    })
})

describe('the release notification', () => {
    test('reproducer: closing a window notifies once; closing it again is silent', () => {
        const heard = vi.fn()
        const stop = onChatReleased(heard)
        const window = openComposerWindow(key)
        window.close()
        window.close()
        expect(heard).toHaveBeenCalledTimes(1)
        expect(heard).toHaveBeenCalledWith(key)
        stop()
    })

    test('reproducer: the entry is gone when the listener hears it', () => {
        let openAtNotice: boolean | null = null
        const stop = onChatReleased((target) => { openAtNotice = composerWindowFor(target) })
        openComposerWindow(key).close()
        expect(openAtNotice).toBe(false)
        stop()
    })

    test('reproducer: a throwing listener is caught and the others still hear it', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const heard = vi.fn()
        const stopBad = onChatReleased(() => { throw new Error('listener failed') })
        const stopGood = onChatReleased(heard)
        expect(() => notifyChatReleased(key)).not.toThrow()
        expect(heard).toHaveBeenCalledTimes(1)
        stopBad()
        stopGood()
        error.mockRestore()
    })

    test('reproducer: the queue wakes on a release, after the caller\'s own tail (a microtask later)', async () => {
        await postFollowUp(key, { action: 'reroll', source: 'user' })
        notifyChatReleased(key)
        expect(regenerateMock).not.toHaveBeenCalled()
        await flushMicrotasks()
        expect(regenerateMock).toHaveBeenCalledTimes(1)
    })

    test('guard: a removed listener hears nothing', () => {
        const heard = vi.fn()
        onChatReleased(heard)()
        notifyChatReleased(key)
        expect(heard).not.toHaveBeenCalled()
    })
})
