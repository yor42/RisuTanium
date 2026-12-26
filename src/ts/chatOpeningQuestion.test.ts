/**
 * The pending-question object itself, with the alert replaced: what is stored, and that it is cleared only by
 * its own asker, also when the alert rejects.
 */
import { writable } from 'svelte/store'
import { selectedCharID } from './stores.svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ select: vi.fn() }))

vi.mock(import('src/ts/alert'), () => ({ alertSelect: h.select }) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), () => ({ selectedCharID: writable(-1) }) as unknown as typeof import('src/ts/stores.svelte'))

import { askUnfinished } from './chatOpeningQuestion'
import { pendingChatQuestion, setPendingChatQuestion } from './chatOpeningState.svelte'

const ABOUT = { chaId: 'a', chatId: 'c', askedBy: 'chat' } as const

beforeEach(() => {
    h.select.mockReset()
})

describe('U: askUnfinished', () => {
    test.each([['0', 'plain'], ['1', 'normal'], ['2', 'cancel'], ['', 'cancel']])('answer %j means %s', async (choice, meaning) => {
        h.select.mockResolvedValue(choice)

        expect(await askUnfinished(ABOUT, (answer) => answer)).toBe(meaning)
        expect(pendingChatQuestion()).toBeNull()
    })

    test('a change of the selection withdraws the question it shows', async () => {
        h.select.mockImplementation((_choices: string[], _text: string, options: { signal: AbortSignal }) => new Promise<string>((resolve) => {
            options.signal.addEventListener('abort', () => resolve('2'), { once: true })
            selectedCharID.set(3)
        }))

        expect(await askUnfinished(ABOUT, (answer) => answer)).toBe('cancel')
    })

    test('the question is stored while the action runs', async () => {
        h.select.mockResolvedValue('1')

        await askUnfinished(ABOUT, () => {
            expect(pendingChatQuestion()?.chaId).toBe('a')
        })

        expect(pendingChatQuestion()).toBeNull()
    })

    test('an alert that rejects leaves no pending question', async () => {
        h.select.mockRejectedValue(new Error('alert failed'))

        await expect(askUnfinished(ABOUT, () => 'acted')).rejects.toThrow('alert failed')

        expect(pendingChatQuestion()).toBeNull()
    })

    test('a newer question is not cleared by the older asker', async () => {
        const newer = { chaId: 'b', chatId: 'd', askedBy: 'character', controller: new AbortController() } as const
        h.select.mockImplementation(async () => {
            setPendingChatQuestion(newer)
            return '2'
        })

        await askUnfinished(ABOUT, () => {})

        expect(pendingChatQuestion()).toBe(newer)
        setPendingChatQuestion(newer)
    })
})
