// @vitest-environment jsdom

/**
 * The closed line of stored tool steps, for one stored reply. (G) = guard for a new rule.
 * REAL: the component and the conversation store. MOCKED: `DBState` (a `$state` object).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import type { Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { DBState } from 'src/ts/stores.svelte'
import SavedToolSteps from '../SavedToolSteps.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function show(turn: Partial<Turn>): HTMLElement {
    const conversations = (DBState.db as unknown as { utilityConversations: Array<{ turns: Turn[] }> }).utilityConversations
    conversations[0].turns = [{ id: 'u1', role: 'user', content: 'hi', at: 1 }, { id: 'a1', role: 'assistant', content: 'done', at: 2, state: 'done', ...turn }]
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(SavedToolSteps, { target, props: { conversationId: 'c1', turnId: 'a1' } }), target })
    flushSync()
    return target
}

beforeEach(() => {
    resetConversationWriter()
    DBState.db = {
        utilityConversations: [{ id: 'c1', record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'c1', at: 1 }), mode: 'utility' }, turns: [] }],
    } as unknown as Database
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
})

describe('the closed line of one reply', () => {
    test('T12 (G) a failed or stopped reply shows its steps', () => {
        for (const state of ['failed', 'stopped']) {
            const root = show({ state, steps: [{ name: 'folder_read', summary: 'a.txt', outcome: 'stopped' }] })
            expect(root.querySelector('summary')!.textContent?.trim()).toBe(language.utility.steps.savedHeading(1))
            expect(root.textContent).toContain(language.utility.steps.outcome.stopped)
        }
    })

    test('(G) a checklist that was not stored says so', () => {
        const root = show({ steps: [{ name: 'update_checklist', summary: '', outcome: 'refused' }, { name: 'update_checklist', summary: '', outcome: 'ran' }] })

        const rows = [...root.querySelectorAll('li')].map((row) => row.textContent)
        expect(rows[0]).toContain(language.utility.steps.checklistNotChanged)
        expect(rows[1]).toContain(language.utility.steps.outcome.ran)
    })

    test('T12 (G) an outcome this build does not know shows the name without a word', () => {
        const root = show({ steps: [{ name: 'folder_read', summary: '', outcome: 'teleported' }] })

        const row = root.querySelector('li')!
        expect(row.textContent?.trim()).toBe('folder_read')
        expect(row.querySelectorAll('bdi')).toHaveLength(1)
    })

    test('T12 (G) markup in a name or path stays text', () => {
        const root = show({ steps: [{ name: '<b>n</b>', summary: '<img src=x>.txt', outcome: 'ran' }] })

        expect(root.querySelector('b, img')).toBeNull()
        expect(root.querySelector('li')!.textContent).toContain('<b>n</b>')
        expect(root.querySelector('li')!.textContent).toContain('<img src=x>.txt')
    })

    test('E5 (G) the via word is shown only for grant, run, server and auto-create', () => {
        const vias = ['grant', 'run', 'server', 'auto-create', 'dialog', 'auto', 'constructor']
        const root = show({ steps: vias.map((via) => ({ name: via, summary: '', outcome: 'ran', via })) })

        const words = [...root.querySelectorAll('li')].map((row) => row.querySelectorAll('span').length)
        expect(words).toEqual([2, 2, 2, 2, 1, 1, 1])
    })

    test('T12 (G) a count without steps shows the line', () => {
        const root = show({ stepsOmitted: 4 })

        expect(root.querySelector('summary')!.textContent?.trim()).toBe(language.utility.steps.savedHeading(4))
        expect(root.textContent).toContain(language.utility.steps.savedOmitted(4))
        expect(root.querySelector('ul')).toBeNull()
    })

    test('(G) a reply with neither steps nor a count shows nothing', () => {
        expect(show({}).textContent?.trim()).toBe('')
        expect(show({ steps: [] }).textContent?.trim()).toBe('')
    })
})
