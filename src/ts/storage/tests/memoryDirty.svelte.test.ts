/**
 * T-A7: every write of the assistant memory writers marks the page dirty through the generic top-level change effect of
 * `registerDbChangeEffects`, under the async scheduler the build runs with. The writers are the real ones (`memoryStore.ts`) over
 * a `$state` stand-in of `DBState` that has no write hook, so a mutation the generic effect misses would be seen. Guard: it
 * passes with or without any memory code, because the generic effect snapshots every top-level key; it pins the premise that no
 * partition narrows the dependency.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import type { toSaveType } from '../risuSave'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('../../stores.svelte')
})

import { DBState } from '../../stores.svelte'
import { createAssistant } from '../../process/utility/assistants/assistantStore'
import {
    clearAssistantNotes, createNote, deleteNote, editNote, leaveOutChatMessage, removeAssistantMemory, restoreChatMessage, setCasualMemory, setLegacyChoice,
    setNoteDisabled, suppressSource, unsuppressSource,
} from '../../process/utility/assistants/memoryStore'
import { createConversation, resetConversationWriter, settleAssistantTurn } from '../../process/utility/conversations/conversationStore'
import { setWorkspaceMemorySwitch } from '../../process/utility/workspace/workspaceConfig'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(): Database {
    return {
        botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [], theme: '',
        taskPresets: [{ id: 'p-1', name: 'One' }],
    } as unknown as Database
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

function startEffects(): ReturnType<typeof vi.fn> {
    DBState.db = profile()
    const markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker: makeTracker(), markChanged })
    })
    flushSync()
    markChanged.mockClear()
    return markChanged
}

function marks(markChanged: ReturnType<typeof vi.fn>, write: () => void): boolean {
    markChanged.mockClear()
    write()
    flushSync()
    return markChanged.mock.calls.some((call) => call[0] === true)
}

describe('T-A7: the memory writers mark the page dirty', () => {
    test('the first write on a profile that lacks the key, then every nested edit and the removal', () => {
        const markChanged = startEffects()
        const assistant = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
        flushSync()
        let note = ''

        expect(marks(markChanged, () => { note = (createNote(assistant, 'likes tea') as { id: string }).id })).toBe(true)
        expect(marks(markChanged, () => { editNote(assistant, note, 'likes coffee') })).toBe(true)
        expect(marks(markChanged, () => { setNoteDisabled(assistant, note, true) })).toBe(true)
        expect(marks(markChanged, () => { setNoteDisabled(assistant, note, false) })).toBe(true)
        expect(marks(markChanged, () => { suppressSource(assistant, { conversationId: 'c', rawHash: 'h' }) })).toBe(true)
        expect(marks(markChanged, () => { unsuppressSource(assistant, 'c', 'h') })).toBe(true)
        expect(marks(markChanged, () => { setLegacyChoice('include') })).toBe(true)
        expect(marks(markChanged, () => { setLegacyChoice('exclude') })).toBe(true)
        expect(marks(markChanged, () => { expect(setCasualMemory(true)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(setCasualMemory(false)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(leaveOutChatMessage({ conversationId: 'c', rawHash: 'h' })).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(restoreChatMessage('c', 'h')).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { deleteNote(assistant, note) })).toBe(true)
        expect(marks(markChanged, () => { createNote(assistant, 'again') })).toBe(true)
        expect(marks(markChanged, () => { clearAssistantNotes(assistant) })).toBe(true)
        expect(marks(markChanged, () => { createNote(assistant, 'last') })).toBe(true)
        expect(marks(markChanged, () => { removeAssistantMemory(assistant) })).toBe(true)
        expect(DBState.db.utilityMemory?.notes).toEqual([])
    })
})

describe('hybrid memory writers mark the page dirty', () => {
    test('a workspace memory switch on and off, and a settled reply that carries a used-memory member', () => {
        const markChanged = startEffects()
        DBState.db.utilityWorkspaces = [{ id: 'w', name: 'W', createdAt: 1, files: [] }]
        resetConversationWriter()
        flushSync()

        expect(marks(markChanged, () => { expect(setWorkspaceMemorySwitch('w', 'chatsOut', true)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(setWorkspaceMemorySwitch('w', 'chatsOut', false)).toEqual({ ok: true }) })).toBe(true)

        const record = { mode: 'hybrid', workspaceId: null, preset: null, title: 't', createdAt: 1, updatedAt: 1 }
        expect(marks(markChanged, () => { expect(createConversation({ id: 'c', record, turns: [] }).ok).toBe(true) })).toBe(true)
        const member = { v: 1, owner: { kind: 'assistant', assistantId: 'a' }, total: 1, items: [{ k: 'note', id: 'n', h: 'x' }] }
        expect(marks(markChanged, () => {
            expect(settleAssistantTurn('c', { id: 't1', role: 'assistant', content: 'r', at: 2, state: 'done', usedMemory: member }, 0).ok).toBe(true)
        })).toBe(true)
        expect(DBState.db.utilityConversations?.[0] && 'turns' in DBState.db.utilityConversations[0] ? DBState.db.utilityConversations[0].turns[0].usedMemory : null).toEqual(member)
    })
})
