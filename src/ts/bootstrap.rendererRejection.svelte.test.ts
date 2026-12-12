// @vitest-environment jsdom
/**
 * The page's unhandled-rejection handler: a renderer load failure was already reported once, with its retry, by
 * `ensureRenderer`, so the rows it leaves empty reject without a second alert. Every other reason is still reported.
 *
 * Only `./platform` and `./stores.svelte` are mocked, as in the sibling bootstrap tests; `./alert` keeps its real exports
 * except `alertError`, which is the observed report.
 *
 * Labels: G = guard (the suppression is a new rule; mutants are the evidence).
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from './storage/database.svelte'

vi.mock(import('./platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('./platform'))

vi.mock(import('./stores.svelte'), () => {
    const state = $state({ db: { characters: [] } as unknown as Database })
    const selIdState = $state({ selId: -1 })
    return {
        DBState: state,
        selIdState,
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        selectedCharID: writable(-1),
        loadedStore: writable(false),
        LoadingStatusState: writable(''),
    } as unknown as typeof import('./stores.svelte')
})

vi.mock(import('./alert'), async (importOriginal) => ({
    ...(await importOriginal<typeof import('./alert')>()),
    alertError: vi.fn(),
}))

import { updateErrorHandling } from './bootstrap'
import { alertError } from './alert'
import { RendererUnavailableError } from './parser/rendererChunk.svelte'

function rejection(reason: unknown): Event {
    const event = new Event('unhandledrejection', { cancelable: true })
    Object.defineProperty(event, 'reason', { value: reason })
    window.dispatchEvent(event)
    return event
}

describe('unhandledrejection handler', () => {
    beforeAll(() => {
        updateErrorHandling()
    })

    beforeEach(() => {
        vi.mocked(alertError).mockClear()
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    test('G T11a: a renderer load failure raises no alert', () => {
        rejection(new RendererUnavailableError(new Error('chunk 404')))
        expect(alertError).not.toHaveBeenCalled()
    })

    test('G T11b: any other reason is still reported', () => {
        const reason = new Error('something else')
        rejection(reason)
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(alertError).toHaveBeenCalledWith(reason)
    })
})