// @vitest-environment jsdom

/**
 * The Utility questions the screen and Home hold (`utilityQuestions`): the exact texts, the signal that ends an in-run
 * question, and the lazily loaded dialog. NA = new API (red evidence is the mutant that drops the signal or the text).
 */
import { describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ alertConfirm: vi.fn(async (_message: string, _options?: { signal?: AbortSignal | null }) => true) }))

vi.mock('src/ts/alert', () => ({ alertConfirm: h.alertConfirm }))

import { language } from 'src/lang'
import { formatWhen } from '../formatWhen'
import { lazyAlertConfirm, utilityQuestions } from '../utilityQuestions.svelte'

describe('utilityQuestions', () => {
    test('Q1 NA: the pre-send cap question carries the formatted numbers and no signal', async () => {
        const confirm = vi.fn(async (_message: string, _options?: { signal?: AbortSignal | null }) => true)
        const prompts = utilityQuestions(confirm)

        expect(await prompts.confirmCap({ phase: 'pre-send', used: 1234567, limit: 500000 })).toBe(true)

        expect(confirm).toHaveBeenCalledExactlyOnceWith(
            language.utility.capReachedPreSend((1234567).toLocaleString(), (500000).toLocaleString()),
            { signal: undefined },
        )
    })

    test('Q1 NA: the in-run cap question passes the run signal, so a stopped run dismisses it', async () => {
        const confirm = vi.fn(async (_message: string, _options?: { signal?: AbortSignal | null }) => false)
        const prompts = utilityQuestions(confirm)
        const controller = new AbortController()

        expect(await prompts.confirmCap({ phase: 'in-run', used: 10, limit: 5, signal: controller.signal })).toBe(false)

        expect(confirm).toHaveBeenCalledExactlyOnceWith(
            language.utility.capReachedInRun((10).toLocaleString(), (5).toLocaleString()),
            { signal: controller.signal },
        )
    })

    test('Q1 NA: the delete-oldest question names one conversation or several, and an empty title reads as untitled', async () => {
        const confirm = vi.fn(async (_message: string, _options?: { signal?: AbortSignal | null }) => true)
        const prompts = utilityQuestions(confirm)

        await prompts.confirmDeleteOldest({ reason: 'count', title: 'Old one', updatedAt: 500, remove: 1 })
        await prompts.confirmDeleteOldest({ reason: 'count', title: '', updatedAt: 600, remove: 3 })

        expect(confirm.mock.calls[0]).toEqual([language.utility.deleteOldestConfirm('Old one', formatWhen(500))])
        expect(confirm.mock.calls[1]).toEqual([language.utility.deleteOldestConfirmMany(3, language.utility.history.untitled, formatWhen(600))])
    })

    test('Q1 NA: the lazy dialog forwards the message and options to the alert dialog', async () => {
        const controller = new AbortController()

        expect(await lazyAlertConfirm('question', { signal: controller.signal })).toBe(true)

        expect(h.alertConfirm).toHaveBeenCalledExactlyOnceWith('question', { signal: controller.signal })
    })
})
