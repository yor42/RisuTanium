// @vitest-environment jsdom

/**
 * The Hybrid entry (#1271 S2): `hybridEntryVisible` and `openHybridEntry`. RR = regression reproducer, CG = compatibility
 * guard. `hybridEntry.ts` does not exist before this stage, so on the pre-change base this file fails at import, not by
 * assertion; the behaviours it pins through the engine (U1, R2) are reproduced by assertion in `hybridFlip.svelte.test.ts`.
 *
 * REAL: the entry, the conversation engine and writer, the run registry, the page-mode store, the gate store. MOCKED: the
 * model request, the desktop-transport probe, the confirm dialog (`openHybridEntry` loads it with `import()`, so the mock
 * is registered by module) and `DBState`.
 */
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    desktop: true,
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import { language } from 'src/lang'
import type { ModeState } from 'src/ts/storage/homeModes'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import {
    getUtilityMode, newUtilityConversation, sendUtility, setUtilityMode, setUtilityWorkspace, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { bindAppDataReading, clearAppDataReading, readingChaId } from 'src/ts/process/utility/appDataReading.svelte'
import { hybridEntryVisible, openHybridEntry, openUtilityEntry, openUtilityScreen, startHybridConversation, startUtilityConversation } from '../hybridEntry'
import { utilityOpen } from '../utilityGate'

const ALL: ModeState = { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false }
const NO_HYBRID: ModeState = { visibleModes: ['rp', 'utility'], hideUnusedModes: true }
const ONLY_HYBRID: ModeState = { visibleModes: ['hybrid'], hideUnusedModes: true }

beforeEach(async () => {
    h.desktop = true
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
        utilityWorkspaces: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
    utilityOpen.set(false)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    utilityOpen.set(false)
    clearAppDataReading()
    resetPageStorageModeForTests()
})

describe('hybridEntryVisible (RR): shown iff the Hybrid toggle is on and Utility is available', () => {
    test('RR: all four combinations of toggle and Utility availability', () => {
        const store2 = { kind: 'store2' } as const
        expect(hybridEntryVisible(ALL, store2)).toBe(true)
        expect(hybridEntryVisible(ONLY_HYBRID, store2)).toBe(true)
        expect(hybridEntryVisible(NO_HYBRID, store2)).toBe(false)
        h.desktop = false
        expect(hybridEntryVisible(ALL, store2)).toBe(false)
        h.desktop = true
        expect(hybridEntryVisible(ALL, { kind: 'unset' })).toBe(false)
        expect(hybridEntryVisible(NO_HYBRID, { kind: 'unset' })).toBe(false)
    })
})

describe('U11 (RR): openHybridEntry', () => {
    test('RR: an empty conversation becomes Hybrid with no ask and the screen opens', async () => {
        // A workspace picked on the empty conversation is state a New would reset, so it shows the entry ran no New.
        expect(setUtilityWorkspace('w1')).toBe(true)
        const before = utilityConversation.conversationId

        expect(await openHybridEntry()).toBe(true)

        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.workspaceId).toBe('w1')
        expect(h.confirm).not.toHaveBeenCalled()
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
    })

    test('RR: a saved Utility conversation with turns is left in History and a new Hybrid one opens', async () => {
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const oldId = utilityConversation.conversationId
        expect(getSavedConversation(oldId)).toBeDefined()

        expect(await openHybridEntry()).toBe(true)

        expect(getUtilityMode()).toBe('hybrid')
        expect(utilityConversation.conversationId).not.toBe(oldId)
        expect(utilityConversation.turns).toHaveLength(0)
        expect(getSavedConversation(oldId)!.record.mode).toBe('utility')
        expect(getSavedConversation(oldId)!.turns.map((turn) => turn.content)).toEqual(['hello', 'reply'])
        expect(get(utilityOpen)).toBe(true)
        // The ask is for a run or an unsaved conversation; a saved idle one is already kept.
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('RR: an unsaved conversation with turns asks; No changes nothing, Yes starts the Hybrid one', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId
        h.confirm.mockResolvedValueOnce(false)

        expect(await openHybridEntry()).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.newConversationConfirm)
        expect(getUtilityMode()).toBe('utility')
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)

        expect(await openHybridEntry()).toBe(true)

        expect(h.confirm).toHaveBeenCalledTimes(2)
        expect(getUtilityMode()).toBe('hybrid')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(get(utilityOpen)).toBe(true)
    })

    test('RR: a live run asks; No changes nothing (mode, run, screen), Yes stops the run and opens Hybrid', async () => {
        let release!: () => void
        h.request.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ type: 'success', result: 'late' }) }))
        const sending = sendUtility('p1', 'long job')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        const run = utilityConversation.runId
        expect(run).not.toBeNull()
        h.confirm.mockResolvedValueOnce(false)

        expect(await openHybridEntry()).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(getUtilityMode()).toBe('utility')
        expect(utilityConversation.runId).toBe(run)
        expect(get(utilityOpen)).toBe(false)

        expect(await openHybridEntry()).toBe(true)

        expect(h.confirm).toHaveBeenCalledTimes(2)
        expect(utilityConversation.runId).toBeNull()
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
        release()
        await sending
        // The stopped run's late text cannot reach the new conversation.
        expect(utilityConversation.turns).toHaveLength(0)
    })

    test('RR: an open Hybrid conversation with turns is unchanged: no ask, no New, and the screen opens', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const id = utilityConversation.conversationId

        expect(await openHybridEntry()).toBe(true)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
    })

    test('RR: while a first send is being prepared the entry changes nothing and the screen stays closed', async () => {
        utilityConversation.preparing = true
        const before = utilityConversation.conversationId

        expect(await openHybridEntry()).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(getUtilityMode()).toBe('utility')
        expect(get(utilityOpen)).toBe(false)
    })
})

describe('#1579 (RR): openUtilityEntry("utility")', () => {
    test('RR: an empty Hybrid conversation becomes Utility with no ask and the screen opens', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)

        expect(await openUtilityEntry('utility')).toBe(true)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(getUtilityMode()).toBe('utility')
        expect(get(utilityOpen)).toBe(true)
    })

    test('RR: an unsaved Hybrid conversation with turns asks; No changes nothing, Yes opens Utility', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        h.confirm.mockResolvedValueOnce(false)

        expect(await openUtilityEntry('utility')).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.newConversationConfirm)
        expect(getUtilityMode()).toBe('hybrid')
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)

        expect(await openUtilityEntry('utility')).toBe(true)

        expect(getUtilityMode()).toBe('utility')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(get(utilityOpen)).toBe(true)
    })

    test('CG: an open Utility conversation is unchanged: no ask, and the screen opens', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'kept' })

        expect(await openUtilityEntry('utility')).toBe(true)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(true)
    })
})
describe('the reading binding of the entries', () => {
    test('R T-BIND7: a granted entry binds the chaId it was given; one with none, or a declined one, binds nothing', async () => {
        expect(await openHybridEntry({ readingChaId: 'alice' })).toBe(true)
        expect(readingChaId()).toBe('alice')

        utilityOpen.set(false)
        expect(await openHybridEntry()).toBe(true)
        expect(readingChaId()).toBeNull()

        utilityOpen.set(false)
        clearAppDataReading()
        utilityConversation.mode = 'utility'
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        h.confirm.mockResolvedValueOnce(false)
        expect(await openHybridEntry({ readingChaId: 'alice' })).toBe(false)
        expect(readingChaId()).toBeNull()
        expect(get(utilityOpen)).toBe(false)
    })

    test('C T-BIND7: a declined entry leaves an existing binding alone', async () => {
        bindAppDataReading('alice')
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        h.confirm.mockResolvedValueOnce(false)
        expect(await openHybridEntry({ readingChaId: 'bob' })).toBe(false)
        expect(readingChaId()).toBe('alice')
    })

    test('C T-BIND8: a new conversation on the same screen keeps the binding', async () => {
        expect(await openHybridEntry({ readingChaId: 'alice' })).toBe(true)
        expect(await newUtilityConversation(async () => true)).toBe(true)
        expect(readingChaId()).toBe('alice')
    })

    test('C T-BIND8: every other entry onto a closed screen drops a binding left earlier', async () => {
        const entries: Array<[string, () => Promise<unknown> | unknown]> = [
            ['openUtilityScreen', () => openUtilityScreen()],
            ['openUtilityEntry utility', () => openUtilityEntry('utility')],
            ['startHybridConversation', () => startHybridConversation()],
            ['startUtilityConversation', () => startUtilityConversation()],
        ]
        for (const [label, enter] of entries) {
            utilityOpen.set(false)
            bindAppDataReading('alice')
            await enter()
            expect(get(utilityOpen), label).toBe(true)
            expect(readingChaId(), label).toBeNull()
        }
    })

    test('C T-BIND8 N1: an entry onto the screen that is already open keeps the binding', async () => {
        utilityOpen.set(true)
        bindAppDataReading('alice')
        openUtilityScreen()
        expect(readingChaId()).toBe('alice')
        expect(await startHybridConversation()).toBe(true)
        expect(readingChaId()).toBe('alice')
    })
})
