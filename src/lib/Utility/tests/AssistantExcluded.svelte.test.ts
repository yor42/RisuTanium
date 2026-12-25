// @vitest-environment jsdom

/**
 * T-2c: the list of messages left out of an assistant's memory. NEW (no pre-fix base): its value is the mutants it kills. M29
 * (Use again unsuppresses by conversation only) turns it red.
 *
 * REAL: the component, the suppression writers, the conversation store's writer. MOCKED: `stores.svelte`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, disableHighlight: writable(true), settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
const writerFault = vi.hoisted(() => ({ on: false }))
vi.mock('src/ts/process/utility/assistants/memoryStore', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/utility/assistants/memoryStore')>()
    return {
        ...real,
        unsuppressSource: (...args: Parameters<typeof real.unsuppressSource>) => {
            if (writerFault.on) throw new Error('writer fault')
            return real.unsuppressSource(...args)
        },
    }
})

import { language } from 'src/lang'
import { clearAssistantDeleting, markAssistantDeleting } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { leaveOutChatMessage, suppressSource } from 'src/ts/process/utility/assistants/memoryStore'
import { createConversation, newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { DBState } from 'src/ts/stores.svelte'
import { formatWhen } from '../formatWhen'
import AssistantExcluded from '../memory/AssistantExcluded.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''
let B = ''

const container = () => DBState.db.utilityMemory as unknown as { suppressed?: Array<Record<string, unknown>> } | undefined
const rows = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-memory-excluded-row"]'))
const click = (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

function mountExcluded(assistantId: string = A, onfocusfallback?: () => void): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(AssistantExcluded, { target, props: { assistantId, onfocusfallback } }), target })
    flushSync()
    return target
}

function saveChat(id: string, firstText: string): void {
    const written = createConversation({ id, record: newConversationRecord({ workspaceId: null, preset: null, firstText, at: 5000 }), turns: [] })
    expect(written.ok).toBe(true)
}

beforeEach(() => {
    resetConversationWriter()
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'Alpha' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'Beta' }) as { id: string }).id
})
afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    document.body.innerHTML = ''
    clearAssistantDeleting(A)
    writerFault.on = false
    resetConversationWriter()
    DBState.db = {} as unknown as Database
})

describe('the list', () => {
    test('nothing is shown while the assistant has no suppression', () => {
        suppressSource(B, { conversationId: 'chat-1', rawHash: 'h-1' })

        expect(mountExcluded(A).querySelector('[data-testid="manager-memory-excluded"]')).toBeNull()
    })

    test('only this assistant\'s suppressions are listed, named by the chat title or as a deleted chat, with their date', () => {
        saveChat('chat-1', 'Trip plan')
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' }, 1234)
        suppressSource(A, { conversationId: 'chat-gone', rawHash: 'h-2' }, 5678)
        suppressSource(B, { conversationId: 'chat-1', rawHash: 'h-3' })
        const root = mountExcluded(A)

        expect(root.querySelector('h3')?.textContent).toBe(text.excludedHeading)
        // Newest first: the later suppression is the first row.
        expect(rows(root).map((row) => row.querySelector('span')?.textContent)).toEqual([text.excludedRowGone, text.excludedRow('Trip plan')])
        expect(rows(root)[1].textContent).toContain(formatWhen(1234))
        expect(root.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite')
    })
})

test('#2917 R: a message of an Iris history import is named after its character', () => {
    DBState.db.characters = [{ chaId: 'here', name: 'Alice' }] as never
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'Iris history', at: 5000, importedFrom: 'dialogue:here' })
    expect(createConversation({ id: 'chat-i', record, turns: [] }).ok).toBe(true)
    suppressSource(A, { conversationId: 'chat-i', rawHash: 'h-1' })

    expect(rows(mountExcluded(A))[0].querySelector('span')?.textContent).toBe(text.excludedRow('Iris history: Alice'))
})

describe('Use again', () => {
    test('M29: it lifts exactly that message: the same conversation with another hash and another assistant\'s entry stay', () => {
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' })
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-2' })
        suppressSource(B, { conversationId: 'chat-1', rawHash: 'h-1' })
        const root = mountExcluded(A)

        // Newest first: h-2 is the first row.
        click(root.querySelectorAll<HTMLElement>('[data-testid="manager-memory-excluded-undo"]')[1])

        expect(container()?.suppressed?.map((entry) => [entry.assistantId, entry.rawHash])).toEqual([[A, 'h-2'], [B, 'h-1']])
        expect(rows(root)).toHaveLength(1)
    })

    test('focus goes to the next row, and to the fallback after the last one', async () => {
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' })
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-2' })
        const fallback = vi.fn()
        const root = mountExcluded(A, fallback)

        click(root.querySelectorAll<HTMLElement>('[data-testid="manager-memory-excluded-undo"]')[0])
        await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('[data-testid="manager-memory-excluded-undo"]')))
        expect(fallback).not.toHaveBeenCalled()

        click(root.querySelector('[data-testid="manager-memory-excluded-undo"]'))
        await vi.waitFor(() => expect(fallback).toHaveBeenCalledTimes(1))
        expect(container()?.suppressed).toEqual([])
    })

    test('a refused write shows its text in the status region and keeps the row', () => {
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' })
        const root = mountExcluded(A)
        markAssistantDeleting(A)

        click(root.querySelector('[data-testid="manager-memory-excluded-undo"]'))
        expect(root.querySelector('[data-testid="manager-memory-excluded-notice"]')?.textContent).toBe(text.refusal.deleting)
        expect(rows(root)).toHaveLength(1)
        expect(container()?.suppressed).toHaveLength(1)
    })

    test('a throwing write is caught, logged and shown as the failure text, and the row stays', () => {
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' })
        const root = mountExcluded(A)
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
        writerFault.on = true

        try {
            click(root.querySelector('[data-testid="manager-memory-excluded-undo"]'))
            expect(root.querySelector('[data-testid="manager-memory-excluded-notice"]')?.textContent).toBe(text.refusal.failed)
            expect(errors).toHaveBeenCalled()
            expect(rows(root)).toHaveLength(1)
        }
        finally {
            errors.mockRestore()
        }
    })
})

describe('chat titles', () => {
    test('a chat title is bidi-escaped before it is shown', () => {
        const record = newConversationRecord({ workspaceId: null, preset: null, firstText: 'x', at: 5000 })
        record.title = `${String.fromCharCode(0x202e)}evil`
        expect(createConversation({ id: 'chat-1', record, turns: [] }).ok).toBe(true)
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' })
        const root = mountExcluded(A)

        const label = rows(root)[0].querySelector('span')?.textContent
        expect(label).toBe(text.excludedRow('\\u202eevil'))
        expect(label).not.toContain(String.fromCharCode(0x202e))
    })
})

describe('the chats bound to the assistant', () => {
    const leftOutOf = () => (container() as { chatLeftOut?: Array<Record<string, unknown>> } | undefined)?.chatLeftOut

    function saveBound(id: string, title: string, assistantId: string | undefined): void {
        const record = newConversationRecord({ workspaceId: null, preset: null, firstText: title, at: 5000, ...(assistantId === undefined ? {} : { assistantId }) })
        expect(createConversation({ id, record, turns: [] }).ok).toBe(true)
    }

    test('T29: its list holds the entries of the chats bound to it and its own suppressions, never an unbound or another assistant\'s chat', () => {
        saveBound('mine', 'Mine', A)
        saveBound('theirs', 'Theirs', B)
        saveBound('free', 'Free', undefined)
        suppressSource(A, { conversationId: 'chat-x', rawHash: 'h-s' }, 10)
        leaveOutChatMessage({ conversationId: 'mine', rawHash: 'h-1' }, 20)
        leaveOutChatMessage({ conversationId: 'theirs', rawHash: 'h-2' }, 30)
        leaveOutChatMessage({ conversationId: 'free', rawHash: 'h-3' }, 40)
        const root = mountExcluded(A)

        expect(rows(root).map((row) => row.querySelector('span')?.textContent)).toEqual([text.excludedRow('Mine'), text.excludedRowGone])
    })

    test('Use again on a chat entry restores it and leaves the suppressed list alone; the entry follows the chat when it is bound', () => {
        saveBound('mine', 'Mine', undefined)
        leaveOutChatMessage({ conversationId: 'mine', rawHash: 'h-1' }, 20)
        suppressSource(A, { conversationId: 'mine', rawHash: 'h-1' }, 10)
        expect(rows(mountExcluded(A))).toHaveLength(1)
        resetConversationWriter()
        DBState.db.utilityConversations = []
        saveBound('mine', 'Mine', A)
        const root = mountExcluded(A)
        expect(rows(root)).toHaveLength(2)

        click(root.querySelectorAll<HTMLElement>('[data-testid="manager-memory-excluded-undo"]')[0])

        expect(leftOutOf()).toEqual([])
        expect(container()?.suppressed).toHaveLength(1)
        expect(rows(root)).toHaveLength(1)
    })
})
