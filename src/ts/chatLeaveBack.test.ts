/**
 * Back from an open chat leaves it for Home (DD-040, #1793). (R) = regression reproducer: it fails while no handler
 * registers the leave, because Back then only warns about quitting and the chat stays open.
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// The real store drives chat-parsing effects that need a database; the handler only reads and writes the id.
vi.mock(import('./stores.svelte'), () => ({ selectedCharID: writable(-1), alertStore: writable({ type: 'none', msg: '' }) }) as unknown as typeof import('./stores.svelte'))

import { dispatchBack, registerBackHandler, resetBackHandlersForTests } from './backHandlers'
import { registerChatLeaveBack } from './chatLeaveBack'
import { selectedCharID } from './stores.svelte'

beforeEach(() => {
    resetBackHandlersForTests()
    selectedCharID.set(2)
})

afterEach(() => {
    resetBackHandlersForTests()
    selectedCharID.set(-1)
})

describe('Back from a chat', () => {
    test('(R) leaves the chat for Home', () => {
        registerChatLeaveBack()
        expect(dispatchBack()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test('(R) a surface registered later closes first and the chat stays', () => {
        registerChatLeaveBack()
        let open = true
        registerBackHandler(() => {
            if (!open) return false
            open = false
            return true
        })
        expect(dispatchBack()).toBe(true)
        expect(get(selectedCharID)).toBe(2)
        expect(dispatchBack()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test('on Home it takes nothing, so the quit guard decides (compatibility guard: passes before and after)', () => {
        selectedCharID.set(-1)
        registerChatLeaveBack()
        expect(dispatchBack()).toBe(false)
    })
})
