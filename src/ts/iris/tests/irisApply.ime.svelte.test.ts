// @vitest-environment jsdom
/**
 * Apply wins over a Studio composition (MC-6965): the value Iris applied stays, and only the uncommitted composition
 * of that one field is lost. These pin the behaviour of two real Studio write paths over the real owner history
 * service; they hold before and after the rule and name the single-line field's deviation: a composed name that ends
 * after Apply is written as a later step on top of Iris's value.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { character } from 'src/ts/storage/database.svelte'
import { createFieldWriteController } from 'src/ts/studio/longText/fieldWrite'
import { createCompositionGate } from 'src/ts/studio/toggleBuilderModel'
import { createOwnerHistoryService, type OwnerHistoryService, type StudioResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { openStudio, resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { applyIrisProposal } from '../irisApply'
import { parseProposalArgs, snapshotProposal, type IrisProposal } from '../irisProposal'

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const live = (): Record<string, unknown> => (DBState.db.characters as unknown as Record<string, unknown>[])[0]

let service: OwnerHistoryService

function proposalFor(args: unknown): IrisProposal {
    const target = live() as unknown as character
    const parsed = parseProposalArgs(args, { chaId: target.chaId, name: target.name })
    if ('error' in parsed) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotProposal(target, parsed.parsed)
    if ('error' in snapshot) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

beforeEach(async () => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    studioSwitch.enabled = true
    DBState.db.characters = [
        { type: 'character', chaId: 'A', name: 'Alice', desc: 'd0', firstMessage: 'f0', chats: [], chatPage: 0 },
    ] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => studioScreen.visitId,
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
    })
    await service.whenReady(A)
    expect(openStudio({}, null)).toBe(true)
    expect(studioScreen.open).toBe(true)
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    studioSwitch.enabled = false
})

describe('an Apply that lands during a Studio composition', () => {
    test('T2a a long-text field mid-composition: Iris\'s value stays and the uncommitted composition is dropped', async () => {
        let shown = 'd0'
        const results: Array<StudioResult | null> = []
        const field = createFieldWriteController(
            {
                read: () => live().desc as string,
                write: (value) => service.editText(A, 'desc', value, 'typing'),
                closeStep: () => service.closeOpenStep(A),
            },
            { value: () => shown, reset: (value) => { shown = value } },
            (result) => { results.push(result) },
        )
        field.compositionStart()
        shown = 'd0 compos'
        field.input(true)
        expect(field.composing).toBe(true)

        const outcome = await applyIrisProposal(proposalFor({ description: 'from Iris' }), () => true, { loadService: async () => service })
        expect(outcome.kind).toBe('applied')
        expect(live().desc).toBe('from Iris')

        field.compositionEnd()
        expect(live().desc).toBe('from Iris')
        expect(shown).toBe('from Iris')
        expect(results.at(-1)).toEqual({ ok: false, reason: 'precondition' })
        expect(service.view(A).done.map((step) => step.label)).toEqual([{ kind: 'field', field: 'desc' }])
    })

    test('T2b the name field: the composed name that ends after Apply becomes a later step; each Undo walks back', async () => {
        const gate = createCompositionGate((value) => { service.editText(A, 'name', value, 'typing') })
        gate.start()
        gate.input('Ali', true)

        const outcome = await applyIrisProposal(proposalFor({ name: 'Iris Name' }), () => true, { loadService: async () => service })
        expect(outcome.kind).toBe('applied')
        expect(live().name).toBe('Iris Name')

        gate.end('Alix')
        expect(live().name).toBe('Alix')
        expect(service.view(A).done).toHaveLength(2)
        expect(service.undo(A).ok).toBe(true)
        expect(live().name).toBe('Iris Name')
        expect(service.undo(A).ok).toBe(true)
        expect(live().name).toBe('Alice')
    })
})
