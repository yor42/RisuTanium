// @vitest-environment jsdom

/**
 * S2a: the list of messages left out of the memory of chats without an assistant (T29). The entries live in `chatLeftOut` and
 * follow their chat, so this list holds every entry whose chat is not bound to an assistant that exists. REAL: the component,
 * the left-out writers, the conversation store's writer. MOCKED: `stores.svelte`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, disableHighlight: writable(true), settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { leaveOutChatMessage, suppressSource } from 'src/ts/process/utility/assistants/memoryStore'
import { createConversation, newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { DBState } from 'src/ts/stores.svelte'
import CasualExcluded from '../memory/CasualExcluded.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let live = ''

const container = () => DBState.db.utilityMemory as unknown as { chatLeftOut?: Array<Record<string, unknown>>, suppressed?: unknown[] } | undefined
const rows = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-memory-casual-excluded-row"]'))
const labels = (root: ParentNode) => rows(root).map((row) => row.querySelector('span')?.textContent)

function mountList(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(CasualExcluded, { target }), target })
    flushSync()
    return target
}

function save(id: string, title: string, binding: Record<string, unknown> = {}): void {
    const record = { ...newConversationRecord({ workspaceId: null, preset: null, firstText: title, at: 5000 }), ...binding }
    expect(createConversation({ id, record, turns: [] }).ok).toBe(true)
}

beforeEach(() => {
    resetConversationWriter()
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    live = (createAssistant({ presetId: 'p-1', name: 'Alpha' }) as { id: string }).id
})
afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    document.body.innerHTML = ''
    resetConversationWriter()
    DBState.db = {} as unknown as Database
})

describe('the profile list', () => {
    test('nothing is shown while there is no entry', () => {
        expect(mountList().querySelector('[data-testid="manager-memory-casual-excluded"]')).toBeNull()
    })

    test('M26: unbound, deleted-assistant, unreadable-binding and deleted-chat entries are all listed; a chat bound to a live assistant and a suppression are not', () => {
        save('free', 'Free chat')
        save('orphan', 'Orphan chat', { assistantId: 'deleted-assistant' })
        save('broken', 'Broken chat', { assistantId: 7 })
        save('mine', 'Mine', { assistantId: live })
        leaveOutChatMessage({ conversationId: 'free', rawHash: 'h-1' }, 10)
        leaveOutChatMessage({ conversationId: 'orphan', rawHash: 'h-2' }, 20)
        leaveOutChatMessage({ conversationId: 'broken', rawHash: 'h-3' }, 30)
        leaveOutChatMessage({ conversationId: 'gone', rawHash: 'h-4' }, 40)
        leaveOutChatMessage({ conversationId: 'mine', rawHash: 'h-5' }, 50)
        suppressSource(live, { conversationId: 'free', rawHash: 'h-6' }, 60)

        const root = mountList()

        expect(root.querySelector('h3')?.textContent).toBe(text.excludedHeading)
        expect(labels(root)).toEqual([text.excludedRowGone, text.excludedRow('Broken chat'), text.casualExcludedDeletedAssistant, text.excludedRow('Free chat')])
    })

    test('Use again restores through chatLeftOut only: the entry goes, a suppression of the same message stays', () => {
        save('free', 'Free chat')
        leaveOutChatMessage({ conversationId: 'free', rawHash: 'h-1' })
        suppressSource(live, { conversationId: 'free', rawHash: 'h-1' })
        const root = mountList()

        root.querySelector<HTMLElement>('[data-testid="manager-memory-casual-excluded-undo"]')?.click()
        flushSync()

        expect(container()?.chatLeftOut).toEqual([])
        expect(container()?.suppressed).toHaveLength(1)
        expect(rows(root)).toHaveLength(0)
    })

    test('an inert container (a newer version) shows no row and is not touched', () => {
        save('free', 'Free chat')
        leaveOutChatMessage({ conversationId: 'free', rawHash: 'h-1' })
        const root = mountList()
        const newer = { ...(container() as Record<string, unknown>), v: 2 }
        DBState.db.utilityMemory = newer as never
        flushSync()

        expect(rows(root)).toHaveLength(0)
        expect(DBState.db.utilityMemory).toEqual(newer)
    })

    test('the entry follows its chat: once the chat is bound to a live assistant it leaves this list', () => {
        save('free', 'Free chat')
        leaveOutChatMessage({ conversationId: 'free', rawHash: 'h-1' })
        const root = mountList()
        expect(rows(root)).toHaveLength(1)

        resetConversationWriter()
        DBState.db.utilityConversations = []
        save('free', 'Free chat', { assistantId: live })
        flushSync()

        expect(rows(root)).toHaveLength(0)
    })
})
