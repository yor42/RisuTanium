// @vitest-environment jsdom

/**
 * The manager's assistant logic: the refusal texts (T3.3, T3.8), duplicate (T3.6, the logic half), delete (T3.1, T3.2, the logic
 * half) and when Start chat is on (T3.13, MGR-R4). All are unit (diagnostic) tests of new modules; the mounted half is in
 * `ManagerAssistants.svelte.test.ts`.
 *
 * REAL: the assistant store and lifecycle, the manager actions and start state, the Home entry, the conversation engine and its
 * writer. MOCKED: the model request, the tokenizer and context window, the confirm dialog, the desktop-transport probe and
 * `DBState` (a plain object, as the sibling engine tests hold it). `removeAssistantRecord` is wrapped in a call counter.
 */
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    removeRecord: vi.fn(),
}))

vi.mock('../process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../alert', () => ({ alertConfirm: h.confirm }))
vi.mock('../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../process/utility/assistants/assistantStore', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../process/utility/assistants/assistantStore')>()
    return {
        ...actual,
        removeAssistantRecord: (id: string) => {
            h.removeRecord(id)
            actual.removeAssistantRecord(id)
        },
    }
})

import { language } from '../../lang'
import { LLMFormat } from '../model/types'
import { setPageStorageMode } from '../storage/pageStorageMode'
import { DBState } from '../stores.svelte'
import { clearAssistantDeleting, findAssistant, markAssistantDeleting, MAX_ASSISTANTS, readAssistants } from '../process/utility/assistants/assistantModel'
import { registerAssistantDeleteStep, resetAssistantDeleteSteps, assistantDeleteConfirmText } from '../process/utility/assistants/assistantLifecycle'
import {
    createAssistant, duplicateAssistant, renameAssistant, setAssistantPersona, setAssistantPreset, setAssistantReadsAppData, type AssistantRefusal,
} from '../process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from '../process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation, utilitySelection } from '../process/utility/utilityConversation.svelte'
import { utilityOpen } from '../../lib/Utility/utilityGate'
import { assistantCopyName, deleteFromManager, duplicateFromManager } from './assistantActions'
import { assistantRefusalText } from './assistantRefusalText'
import { closeManager, managerOpen } from './managerOpen'
import { managerStartState, startFromManager } from './managerStart'

type Db = Record<string, unknown> & { taskPresets: Array<Record<string, unknown>>, utilityAssistants?: unknown[], defaultUtilityAssistantId?: string }
const db = () => DBState.db as unknown as Db

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'FIRST-VOICE' },
            { id: 'p2', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' },
        ],
    }
}

function makeAssistant(presetId: string, name?: string): string {
    const made = createAssistant({ presetId, name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.removeRecord.mockReset()
    resetAssistantDeleteSteps()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    utilityOpen.set(false)
    managerOpen.set(true)
})

afterEach(() => {
    resetAssistantDeleteSteps()
    utilityConversation.mode = 'utility'
    setConversationHooks(null)
    resetConversationWriter()
    utilityOpen.set(false)
    closeManager()
})

describe('refusal texts', () => {
    test('T3.3: every refusal the store gives has its own text, and a refusal never reads as another', () => {
        const alpha = makeAssistant('p1', 'Alpha')
        const refusals = new Map<AssistantRefusal, string>()
        const take = (write: { ok: boolean, reason?: AssistantRefusal }): void => {
            expect(write.ok).toBe(false)
            refusals.set(write.reason!, assistantRefusalText(write.reason!))
        }

        take(renameAssistant('nobody', 'x') as never)
        db().utilityAssistants!.push({ v: 2, id: 'future', presetId: 'p1' })
        take(renameAssistant('future', 'x') as never)
        take(setAssistantPreset(alpha, 'gone') as never)
        markAssistantDeleting(alpha)
        take(renameAssistant(alpha, 'x') as never)
        clearAssistantDeleting(alpha)
        db().utilityAssistants = { not: 'an array' } as never
        take(renameAssistant(alpha, 'x') as never)
        db().utilityAssistants = Array.from({ length: MAX_ASSISTANTS }, (_, index) => ({ v: 1, id: `a${index}`, presetId: 'p1' }))
        take(createAssistant({ presetId: 'p1' }) as never)

        expect([...refusals.keys()].sort()).toEqual(['absent', 'container', 'deleting', 'limit', 'preset-gone', 'unreadable'])
        const texts = [...refusals.values()]
        expect(new Set(texts).size).toBe(6)
        for (const text of texts) {
            expect(text.trim()).not.toBe('')
        }
    })

    test('T3.8: the limit message counts the unreadable records (98 readable plus 2 unreadable), and 100 readable names none', () => {
        db().utilityAssistants = [
            ...Array.from({ length: 98 }, (_, index) => ({ v: 1, id: `a${index}`, presetId: 'p1' })),
            { v: 2, id: 'future-1', presetId: 'p1' },
            'not an object',
        ]

        const made = createAssistant({ presetId: 'p1' })

        expect(made).toEqual({ ok: false, reason: 'limit' })
        expect(assistantRefusalText('limit')).toBe(language.utility.manager.refusalLimit(MAX_ASSISTANTS, 2))
        expect(assistantRefusalText('limit')).toContain('2 saved assistants')

        db().utilityAssistants = Array.from({ length: MAX_ASSISTANTS }, (_, index) => ({ v: 1, id: `b${index}`, presetId: 'p1' }))
        expect(assistantRefusalText('limit')).toBe(language.utility.manager.refusalLimit(MAX_ASSISTANTS, 0))
        expect(assistantRefusalText('limit')).not.toContain("can't be read")
    })
})

describe('duplicate', () => {
    test('T3.6: the copy is made through duplicateAssistant under the copy name and carries setup only', () => {
        const source = makeAssistant('p1', 'Alpha')
        const raw = db().utilityAssistants![0] as Record<string, unknown>
        raw.memory = true
        raw.folderGrants = ['grant-of-the-source']
        raw.futureKey = { n: 1 }

        expect(assistantCopyName(source)).toBe('Alpha (Copy)')
        const made = duplicateFromManager(source)

        expect(made.ok).toBe(true)
        const copy = db().utilityAssistants![1] as Record<string, unknown>
        expect(copy.id).toBe((made as { id: string }).id)
        expect(copy.id).not.toBe(source)
        expect(Object.keys(copy).sort()).toEqual(['id', 'memory', 'name', 'presetId', 'v'])
        expect(copy).toMatchObject({ v: 1, presetId: 'p1', name: 'Alpha (Copy)', memory: true })
        expect(db().utilityAssistants![0]).toBe(raw)

        // The copy of the copy takes the next free number.
        expect(assistantCopyName((made as { id: string }).id)).toBe('Alpha (Copy 2)')
    })

    test('T-DUP1: the copy of an assistant that reads app data starts with the switch off', () => {
        const source = makeAssistant('p1', 'Alpha')
        ;(db().utilityAssistants![0] as Record<string, unknown>).readsAppData = true

        const made = duplicateFromManager(source)

        expect(made.ok).toBe(true)
        const copy = db().utilityAssistants![1] as Record<string, unknown>
        expect(Object.hasOwn(copy, 'readsAppData')).toBe(false)
        expect(findAssistant((made as { id: string }).id)?.readsAppData).toBe(false)
    })

    test('T-VIEW1: the view reads the app-data switch as true only for a stored true', () => {
        const id = makeAssistant('p1', 'Alpha')
        const raw = db().utilityAssistants![0] as Record<string, unknown>
        expect(findAssistant(id)?.readsAppData).toBe(false)
        raw.readsAppData = true
        expect(findAssistant(id)?.readsAppData).toBe(true)
        for (const bad of ['true', 1, 'yes', {}, [true], null, false]) {
            raw.readsAppData = bad
            expect(findAssistant(id)?.readsAppData, String(bad)).toBe(false)
        }
    })

    test('T-FMT1: the setter writes the flag only; a rename keeps it and a future key; the record survives a JSON round trip', () => {
        const id = makeAssistant('p1', 'Alpha')
        const raw = db().utilityAssistants![0] as Record<string, unknown>
        raw.futureKey = { n: 1 }
        expect(setAssistantReadsAppData(id, true)).toEqual({ ok: true, id })
        expect(db().utilityAssistants![0]).toMatchObject({ v: 1, id, presetId: 'p1', readsAppData: true, futureKey: { n: 1 } })
        expect(renameAssistant(id, 'Named').ok).toBe(true)
        expect(db().utilityAssistants![0]).toMatchObject({ name: 'Named', readsAppData: true, futureKey: { n: 1 } })
        const back = JSON.parse(JSON.stringify(db().utilityAssistants)) as unknown[]
        expect(readAssistants(back)[0].readsAppData).toBe(true)
        expect(back[0]).toMatchObject({ futureKey: { n: 1 } })
        expect(setAssistantReadsAppData(id, false).ok).toBe(true)
        expect(db().utilityAssistants![0]).toMatchObject({ readsAppData: false, futureKey: { n: 1 } })
        expect(setAssistantReadsAppData('nobody', true)).toEqual({ ok: false, reason: 'absent' })
    })

    test('T3.6: an unnamed assistant is copied under its preset name; a gone one is refused with its own text', () => {
        const unnamed = makeAssistant('p1')

        const made = duplicateFromManager(unnamed)

        expect(made.ok).toBe(true)
        expect(findAssistant((made as { id: string }).id)?.name).toBe('Fixer (Copy)')
        expect(duplicateFromManager('nobody')).toEqual({ ok: false, text: assistantRefusalText('absent') })
    })

    test('T3.6: the limit refusal of a duplicate carries the unreadable count', () => {
        db().utilityAssistants = [
            ...Array.from({ length: 99 }, (_, index) => ({ v: 1, id: `a${index}`, presetId: 'p1' })),
            { v: 2, id: 'future-1', presetId: 'p1' },
        ]

        expect(duplicateFromManager('a0')).toEqual({ ok: false, text: language.utility.manager.refusalLimit(MAX_ASSISTANTS, 1) })
        expect(duplicateAssistant('a0')).toEqual({ ok: false, reason: 'limit' })
    })
})

describe('delete', () => {
    function step(key: string, remove?: () => 'grants-not-saved' | void | Promise<void>) {
        return registerAssistantDeleteStep({
            key,
            order: 100,
            describe: () => `LINE-OF-${key}`,
            invalidate: () => {},
            remove: remove ?? (() => {}),
        })
    }

    test('T3.1: the confirm shows assistantDeleteConfirmText verbatim, the step lines and the default line included', async () => {
        step('grants')
        const id = makeAssistant('p1', 'Alpha')
        db().defaultUtilityAssistantId = id
        let shown = ''
        h.confirm.mockImplementation(async (message: string) => { shown = message; return false })

        const outcome = await deleteFromManager(id, new Set())

        expect(outcome).toEqual({ deleted: false, notice: null })
        expect(shown).toBe([language.utility.assistantDeleteConfirm('Alpha'), language.utility.assistantDeleteDefault, 'LINE-OF-grants'].join('\n'))
        expect(shown).toBe(assistantDeleteConfirmText({ name: 'Alpha', isDefault: true, conversations: 0, running: false, lines: ['LINE-OF-grants'] }))
        expect(findAssistant(id)).toBeDefined()
        expect(h.removeRecord).not.toHaveBeenCalled()
    })

    test('T3.2: the id is held while the question is open, a second delete is dropped, and the record goes only through deleteAssistant', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const deleting = new Set<string>()
        let answer: (value: boolean) => void = () => {}
        h.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))

        const first = deleteFromManager(id, deleting)
        expect(deleting.has(id)).toBe(true)
        expect(await deleteFromManager(id, deleting)).toEqual({ deleted: false, notice: null })
        expect(h.confirm).toHaveBeenCalledTimes(1)
        answer(true)

        expect(await first).toEqual({ deleted: true, notice: null })
        expect(deleting.has(id)).toBe(false)
        expect(findAssistant(id)).toBeUndefined()
        expect(h.removeRecord).toHaveBeenCalledTimes(1)
    })

    test('T3.3: a step that reports an unsaved grants revoke still deletes, and the outcome carries the restart notice', async () => {
        step('grants', () => 'grants-not-saved')
        const id = makeAssistant('p1', 'Alpha')

        const outcome = await deleteFromManager(id, new Set())

        expect(outcome).toEqual({ deleted: true, notice: language.utility.manager.deleteGrantsNotSaved })
        expect(outcome.notice).toContain('restart')
        expect(findAssistant(id)).toBeUndefined()
    })

    test('T3.2: a failing step names its key, keeps the assistant, and removes no record; absent and declined read differently', async () => {
        step('grants', () => { throw new Error('boom') })
        const id = makeAssistant('p1', 'Alpha')
        const deleting = new Set<string>()
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const failed = await deleteFromManager(id, deleting)

        expect(failed).toEqual({ deleted: false, notice: language.utility.manager.deleteFailed('grants') })
        expect(failed.notice).toContain('grants')
        expect(findAssistant(id)).toBeDefined()
        expect(deleting.has(id)).toBe(false)
        expect(h.removeRecord).not.toHaveBeenCalled()

        expect(await deleteFromManager('nobody', deleting)).toEqual({ deleted: false, notice: language.utility.manager.deleteAbsent })
        markAssistantDeleting(id)
        expect(await deleteFromManager(id, deleting)).toEqual({ deleted: false, notice: language.utility.manager.deleteBusy })
        clearAssistantDeleting(id)
        h.confirm.mockResolvedValue(false)
        resetAssistantDeleteSteps()
        expect(await deleteFromManager(id, deleting)).toEqual({ deleted: false, notice: null })
        expect(h.removeRecord).not.toHaveBeenCalled()
        expect(new Set([language.utility.manager.deleteFailed('grants'), language.utility.manager.deleteAbsent, language.utility.manager.deleteBusy]).size).toBe(3)
    })
})

describe('start state', () => {
    test('T3.13: an assistant on a deleted preset is disabled with the choose-a-preset reason; a persona-less one with the persona reason', () => {
        const dangling = makeAssistant('p1', 'Dangling')
        ;(db().utilityAssistants![0] as { presetId: string }).presetId = 'gone'
        const plain = makeAssistant('p2', 'Plain')
        const voiced = makeAssistant('p1', 'Voiced')

        expect(managerStartState('hybrid', { assistantId: dangling })).toEqual({ enabled: false, reason: language.utility.manager.startAssistantChoosePreset })
        expect(managerStartState('hybrid', { assistantId: plain })).toEqual({ enabled: false, reason: language.utility.manager.startHybridNeedsPersona })
        expect(managerStartState('hybrid', { assistantId: voiced })).toEqual({ enabled: true })
        expect(setAssistantPersona(plain, 'ASSISTANT-VOICE').ok).toBe(true)
        expect(managerStartState('hybrid', { assistantId: plain })).toEqual({ enabled: true })
        expect(setAssistantPersona(plain, '').ok).toBe(true)
        expect(managerStartState('hybrid', { assistantId: plain })).toEqual({ enabled: false, reason: language.utility.manager.startHybridNeedsPersona })
        expect(managerStartState('utility', { assistantId: voiced })).toEqual({ enabled: true })
        expect(managerStartState('utility', { assistantId: plain })).toEqual({ enabled: true })
        expect(managerStartState('utility', { assistantId: dangling })).toEqual({ enabled: false, reason: language.utility.manager.startAssistantChoosePreset })
        expect(managerStartState('utility', { assistantId: 'nobody' })).toEqual({ enabled: false, reason: language.utility.manager.startAssistantGone })
        expect(managerStartState('hybrid', { assistantId: 'nobody' })).toEqual({ enabled: false, reason: language.utility.manager.startAssistantGone })
    })

    test('MGR-R4: an assistant whose preset has a persona starts a bound Hybrid chat and closes the manager; a persona-less one starts nothing', async () => {
        const plain = makeAssistant('p2', 'Plain')
        const voiced = makeAssistant('p1', 'Voiced')

        expect(await startFromManager('hybrid', { assistantId: plain })).toBe(false)
        expect(utilityConversation.assistantId).toBeNull()

        expect(await startFromManager('hybrid', { assistantId: voiced })).toBe(true)
        expect(utilityConversation.mode).toBe('hybrid')
        expect(utilityConversation.assistantId).toBe(voiced)
        expect(utilitySelection.presetId).toBe('p1')
        expect(get(managerOpen)).toBe(false)
    })
})
