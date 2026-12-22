// @vitest-environment jsdom

/**
 * T67 (R): the Utility screen's picker for giving a saved, unbound chat an assistant later (#2413, S2b). A saved chat's
 * assistant pick goes through `bindSavedConversation` after a confirm; the assistant options are enabled only while the
 * chat can be bound, otherwise all are disabled and a reason line says why; the preset options stay disabled once the
 * record is bound, whatever the turn count. Rows are driven through the real <select> with a change event. Killed here:
 * M64 (pickability ignores a missing preset) and M65 (`running` reads only the live-run registry).
 *
 * REAL: the screen, the conversation engine, the writers, the assistant store and the confirm text. MOCKED: the model
 * request, the desktop transport probe, the confirm dialog, the schedule disarm (a hook, real by default), a view without
 * a preset (a hook, off by default), `downloadFile`, `DBState` (a `$state` object) and the model picker.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    disarm: null as null | (() => Promise<{ ok: boolean, reason?: string }>),
    noPreset: null as null | string,
    grants: [] as unknown[],
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
// The list call answers the rows of `h.grants` in the exact `parseList` shape; the availability predicate stays real.
vi.mock('src/ts/process/mcp/folder/folderGrants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderGrants')>()),
    listFolderGrants: async () => ({ ok: true, grants: h.grants, store: 'loaded' }),
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: (message: string) => h.confirm(message) }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})
vi.mock('src/ts/process/utility/schedules/runCommands', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/utility/schedules/runCommands')>()
    return { ...actual, disarmConversationRuns: (id: string) => h.disarm === null ? actual.disarmConversationRuns(id) : h.disarm() }
})
vi.mock('src/ts/process/utility/assistants/assistantModel', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/utility/assistants/assistantModel')>()
    return {
        ...actual,
        findAssistant: (id: string) => {
            const view = actual.findAssistant(id)
            return view !== undefined && h.noPreset === id ? { ...view, presetId: null } : view
        },
    }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { createConversation, getSavedConversation, newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import {
    newUtilityConversation, openUtilityConversation, sendUtility, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { assistantHoldsFolderAccess, folderGrantsSnapshot, refreshFolderGrants, resetFolderGrantsCacheForTests } from 'src/ts/manager/assistantFolders.svelte'
import { closeManager } from 'src/ts/manager/managerOpen'
import { startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { notePageRun, resetPageRunMirrorForTests } from 'src/ts/process/utility/schedules/pageRunMirror.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen as never, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const VOICE = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const OTHER = { id: 'p2', name: 'Other', instructions: 'Other task.', model: 'gpt4omini', persona: 'Other voice.' }

let ann = ''
let bob = ''

function seed(): void {
    DBState.db = {
        hideAllImages: false,
        taskPresets: [VOICE, OTHER],
        utilityWorkspaces: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    const first = createAssistant({ presetId: 'p2', name: 'Ann' })
    const second = createAssistant({ presetId: 'p1', name: 'Bob' })
    if (!first.ok || !second.ok) {
        throw new Error('assistants were not created')
    }
    ann = first.id
    bob = second.id
}

const selectOf = (root: HTMLElement) => root.querySelector<HTMLSelectElement>('select')!
const optionOf = (root: HTMLElement, value: string) => Array.from(selectOf(root).options).find((option) => option.value === value)!
const assistantValue = (id: string) => `assistant:${id}`
const reasonOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="utility-bind-reason"]')
const statusTexts = (root: HTMLElement) => Array.from(root.querySelectorAll('[role="status"]')).map((node) => node.textContent ?? '').filter((text) => text !== '')

function choose(root: HTMLElement, value: string): void {
    const select = selectOf(root)
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

async function settle(): Promise<void> {
    flushSync()
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

/** A saved, unbound chat of one exchange, open and idle. */
async function savedChatWithTurns(): Promise<string> {
    expect((await sendUtility('p1', 'first')).status).toBe('sent')
    flushSync()
    return utilityConversation.conversationId
}

/** A saved, unbound chat with no turns (a created record whose first append failed), opened. */
async function savedChatWithoutTurns(): Promise<string> {
    const id = 'stored-empty'
    const record = newConversationRecord({ mode: 'utility', workspaceId: null, preset: null, firstText: 'first', at: 1 })
    expect(createConversation({ id, record, turns: [] }).ok).toBe(true)
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
    flushSync()
    return id
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.disarm = null
    h.noPreset = null
    h.grants = []
    resetFolderGrantsCacheForTests()
    resetPageStorageModeForTests()
    resetConversationWriter()
    seed()
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    utilityConversation.runId = null
    utilityConversation.preparing = false
    utilityConversation.mode = 'utility'
    resetPageRunMirrorForTests()
    closeManager()
    resetPageStorageModeForTests()
})

describe('T67: the picker of a saved chat', () => {
    test('a saved, idle, unbound chat with turns enables the assistants; a pick confirms, binds the record and the open state, and locks the presets', async () => {
        const chat = await savedChatWithTurns()
        const root = open()
        expect(optionOf(root, assistantValue(ann)).disabled).toBe(false)
        expect(reasonOf(root)).toBeNull()

        choose(root, assistantValue(ann))
        await vi.waitFor(() => expect(getSavedConversation(chat)!.record.assistantId).toBe(ann))
        await settle()

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toContain(language.utility.bind.bindConfirmLead('Ann'))
        expect(utilityConversation.assistantId).toBe(ann)
        expect(utilitySelection.presetId).toBe('p2')
        expect(selectOf(root).value).toBe(assistantValue(ann))
        for (const id of ['p1', 'p2']) {
            expect(optionOf(root, id).disabled).toBe(true)
        }
        expect(optionOf(root, assistantValue(bob)).disabled).toBe(true)
    })

    test('a saved, unbound chat with no turns binds through the record, never in the open state alone, and locks the presets at once', async () => {
        const chat = await savedChatWithoutTurns()
        const root = open()
        expect(optionOf(root, assistantValue(ann)).disabled).toBe(false)

        choose(root, assistantValue(ann))
        await vi.waitFor(() => expect(getSavedConversation(chat)!.record.assistantId).toBe(ann))
        await settle()

        expect(getSavedConversation(chat)!.record.boundLater).toEqual({ v: 1, at: expect.any(Number) })
        expect(utilityConversation.assistantId).toBe(ann)
        for (const id of ['p1', 'p2']) {
            expect(optionOf(root, id).disabled).toBe(true)
        }
        choose(root, 'p1')
        await settle()
        expect(utilityConversation.assistantId).toBe(ann)
        expect(getSavedConversation(chat)!.record.assistantId).toBe(ann)
    })

    test('a declined confirm binds nothing and the select shows the chat as it was', async () => {
        const chat = await savedChatWithTurns()
        const root = open()
        h.confirm.mockResolvedValue(false)

        choose(root, assistantValue(ann))
        await settle()

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(getSavedConversation(chat)!.record.assistantId).toBeUndefined()
        expect(utilityConversation.assistantId).toBeNull()
        expect(selectOf(root).value).toBe('p1')
    })

    test('a disarm that fails binds nothing and says so', async () => {
        const chat = await savedChatWithTurns()
        const root = open()
        h.disarm = async () => ({ ok: false, reason: 'native-refused' })

        choose(root, assistantValue(ann))
        await settle()

        expect(getSavedConversation(chat)!.record.assistantId).toBeUndefined()
        expect(utilityConversation.assistantId).toBeNull()
        expect(statusTexts(root)).toContain(language.utility.bind.refusal.runs)
    })

    test('a send being prepared, with no live run, disables every assistant and says why', async () => {
        await savedChatWithTurns()
        const root = open()

        utilityConversation.preparing = true
        flushSync()

        expect(optionOf(root, assistantValue(ann)).disabled).toBe(true)
        expect(optionOf(root, assistantValue(bob)).disabled).toBe(true)
        expect(reasonOf(root)!.textContent).toBe(language.utility.bind.bindUnavailable.running)
        utilityConversation.preparing = false
        flushSync()
        expect(optionOf(root, assistantValue(ann)).disabled).toBe(false)
        expect(reasonOf(root)).toBeNull()
    })

    test('a run of this module on the chat (the run id is set) does the same', async () => {
        await savedChatWithTurns()
        const root = open()

        utilityConversation.runId = 'run-1'
        flushSync()

        expect(optionOf(root, assistantValue(ann)).disabled).toBe(true)
        expect(reasonOf(root)!.textContent).toBe(language.utility.bind.bindUnavailable.running)
    })

    test('a scheduled page run of the chat that ends re-enables the assistants and clears the reason', async () => {
        const chat = await savedChatWithTurns()
        const root = open()
        const run = startUtilityRun(chat)!
        const release = notePageRun(chat, 'schedule-1')
        // The run's append reassigns the saved list, which is the last tracked change while the run is still live.
        DBState.db.utilityConversations = [...(DBState.db.utilityConversations ?? [])]
        await settle()
        expect(optionOf(root, assistantValue(ann)).disabled).toBe(true)
        expect(reasonOf(root)!.textContent).toBe(language.utility.bind.bindUnavailable.running)

        run.end()
        release()
        await settle()

        expect(optionOf(root, assistantValue(ann)).disabled).toBe(false)
        expect(reasonOf(root)).toBeNull()
    })
    test('an assistant whose view has no preset is not pickable, and the others still are', async () => {
        await savedChatWithTurns()
        h.noPreset = ann
        const root = open()

        expect(optionOf(root, assistantValue(ann)).disabled).toBe(true)
        choose(root, assistantValue(ann))
        await settle()

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.assistantId).toBeNull()
        expect(optionOf(root, assistantValue(bob)).disabled).toBe(false)
    })

    test('a read-only saved chat disables every assistant and shows the read-only copy', async () => {
        await savedChatWithTurns()
        const root = open()

        utilityConversation.readOnly = 'workspace'
        flushSync()

        expect(optionOf(root, assistantValue(ann)).disabled).toBe(true)
        expect(reasonOf(root)!.textContent).toBe(language.utility.refusalReadOnly)
        utilityConversation.readOnly = null
    })

    test('a chat that is not saved and already has turns disables every assistant and says only saved chats can be given one', () => {
        const root = open()
        expect(optionOf(root, assistantValue(ann)).disabled).toBe(false)
        expect(reasonOf(root)).toBeNull()

        utilityConversation.turns = [{ id: 't1', role: 'user', content: 'typed', at: 1 }] as never
        flushSync()

        expect(optionOf(root, assistantValue(ann)).disabled).toBe(true)
        expect(reasonOf(root)!.textContent).toBe(language.utility.bind.bindUnavailable.notSaved)
        utilityConversation.turns = []
    })
})

describe('B-T5 (screen): the confirm reads a fresh grants list', () => {
    const grantOf = (assistantId: string) => ({
        id: 'g-1',
        subject: { kind: 'assistant', id: assistantId },
        label: 'docs',
        canon: 'C:\\docs',
        rights: ['discover', 'read'],
        duration: 'session',
        state: 'ok',
        at: 1,
        name: null,
        auto: null,
        always: { changes: false, delete: null },
    })

    test('bind_confirm_reads_fresh_list (a): a ready snapshot without the grant, then a grant added; the confirm shows the line', async () => {
        await savedChatWithTurns()
        const root = open()
        await refreshFolderGrants()
        expect(folderGrantsSnapshot().kind).toBe('ready')
        expect(assistantHoldsFolderAccess(ann)).toBe('no')
        h.grants = [grantOf(ann)]

        choose(root, assistantValue(ann))
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        await settle()

        expect(h.confirm.mock.calls[0][0]).toContain(language.utility.bind.bindFolderAccess('Ann'))
    })

    test('bind_confirm_reads_fresh_list (b): a ready snapshot with the grant, then the grant dropped; the confirm has no line', async () => {
        await savedChatWithTurns()
        const root = open()
        h.grants = [grantOf(ann)]
        await refreshFolderGrants()
        expect(assistantHoldsFolderAccess(ann)).toBe('yes')
        h.grants = []

        choose(root, assistantValue(ann))
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        await settle()

        expect(h.confirm.mock.calls[0][0]).not.toContain(language.utility.bind.bindFolderAccess('Ann'))
    })
})
