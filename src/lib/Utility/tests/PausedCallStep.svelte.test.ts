// @vitest-environment jsdom

/**
 * The line a paused run left on its reply: shown only for the reply of a waiting call's key, with the file path as text.
 * REAL: the component, the conversation store and the page intake that lands the record. MOCKED: what the intake's page seams
 * touch outside the store.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(), reloadOpenConversation: vi.fn(), utilityCannotSave: () => null, utilityConversation: {},
}))
vi.mock('src/ts/process/utility/utilityRuns.svelte', () => ({ utilityRunLive: () => false }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/globalApi.svelte', () => ({
    afterNextSaveCommit: vi.fn(), getCommittedSaveMarkCount: vi.fn(() => 0), getSaveMarkCount: vi.fn(() => 0), isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => { }), requestSaveNow: vi.fn(),
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/storage/store2/saveLoop', () => ({ withCurrentTree: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertToast: vi.fn() }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postToast: vi.fn(), postUndoToast: vi.fn() }))

import { language } from 'src/lang'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import type { Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { DBState } from 'src/ts/stores.svelte'
import PausedCallStep from '../PausedCallStep.svelte'
import { landCall, landedRunItem } from './fixtures/pausedLanding'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function show(turnId: string): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(PausedCallStep, { target, props: { conversationId: 'c1', turnId } }), target })
    flushSync()
    return target
}

const turnsOf = (): Turn[] => (DBState.db as unknown as { utilityConversations: Array<{ turns: Turn[] }> }).utilityConversations[0].turns

beforeEach(() => {
    resetConversationWriter()
    DBState.db = {
        utilitySchedules: [landedRunItem('c1')],
        utilityConversations: [{ id: 'c1', record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'c1', at: 1 }), mode: 'utility' }, turns: [] }],
    } as unknown as Database
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
})

describe('the step line of a paused run', () => {
    test('the landed reply shows its file and sentence', async () => {
        const id = await landCall({ conversationId: 'c1', attempt: 6, path: 'notes/a.txt', outcome: 'denied', reason: 'user' })

        const root = show(id)

        expect(root.textContent).toContain('notes/a.txt')
        expect(root.textContent).toContain(language.scheduledRuns.pauseStepDenied)
    })

    test('an ordinary scheduled reply with a stored step shows nothing', async () => {
        const id = await landCall({ conversationId: 'c1', attempt: 1, path: 'notes/a.txt', outcome: 'ran' })
        expect(turnsOf().find((turn) => turn.id === id)?.steps).toHaveLength(1)

        expect(show(id).textContent?.trim()).toBe('')
    })

    test('a turn of a chat with a stored step shows nothing', () => {
        turnsOf().push(
            { id: 'u1', role: 'user', content: 'hi', at: 5 },
            { id: 'a1', role: 'assistant', content: 'done', at: 6, state: 'done', steps: [{ name: 'folder_write', summary: 'notes/a.txt', outcome: 'ran' }] },
        )

        expect(show('a1').textContent?.trim()).toBe('')
    })

    test('T12 a reply with marked calls shows only the asked ones', async () => {
        const id = await landCall({
            conversationId: 'c1', attempt: 6, path: 'notes/a.txt', outcome: 'ran',
            steps: { rows: [{ name: 'folder_read', summary: 'other.txt', outcome: 'ran' }], omitted: 0 },
        })
        expect(turnsOf().find((turn) => turn.id === id)?.steps?.map((step) => step.asked)).toEqual([true, undefined])

        const root = show(id)

        expect(root.querySelectorAll('[data-testid="paused-call-step"]')).toHaveLength(1)
        expect(root.textContent).toContain('notes/a.txt')
        expect(root.textContent).not.toContain('other.txt')
    })

    test('markup in a path is shown as text', async () => {
        const id = await landCall({ conversationId: 'c1', attempt: 6, path: 'notes/a.txt', outcome: 'ran' })
        // The builder refuses such a path, but a saved turn can hold any text.
        const step = turnsOf().find((turn) => turn.id === id)?.steps?.[0]
        if (step === undefined) {
            throw new Error('no landed step')
        }
        step.summary = '<img src=x>.txt'

        const root = show(id)

        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('bdi')?.textContent).toContain('<img src=x>')
    })
})
