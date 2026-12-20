// @vitest-environment jsdom
/**
 * Apply keys on the card's own target: a card for A writes A only, never whatever character is open when the user
 * taps. A refuses as `wrong-character` unless the card's character is the open one, is not a group or in cold
 * storage, and is the sole holder of its id. The proposals are built by the real parse and snapshot, as the propose
 * tools build them, over the real owner history service and the real setters.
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
vi.mock('src/lang', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/lang')>()
    return {
        ...actual,
        language: {
            ...actual.language,
            iris: {
                ...actual.language.iris,
                listRow: '{op}: {name}',
                listOpAdd: 'Add',
                listOpChange: 'Change',
                listOpDelete: 'Delete',
                listOpMove: 'Move',
                listOpAddFolder: 'Create folder',
                listOpRenameFolder: 'Rename folder',
                listOpMoveFolder: 'Move folder',
                listOpDeleteFolder: 'Delete folder',
                listOn: 'on',
                listOff: 'off',
            },
        },
    }
})

import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { character } from 'src/ts/storage/database.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { applyIrisProposal, type IrisApplyOutcome } from '../irisApply'
import { parseProposalArgs, snapshotProposal, type IrisAnyProposal } from '../irisProposal'
import { parseListArgs, snapshotListProposal } from '../irisListProposal'

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

type Row = Record<string, unknown>
const characters = (): Row[] => DBState.db.characters as unknown as Row[]
const install = (rows: Row[]): void => { DBState.db.characters = rows as unknown as typeof DBState.db.characters }

function fresh(chaId: string, extra: Row = {}): Row {
    return { type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', alternateGreetings: ['g0'], creatorNotes: '', chats: [], chatPage: 0, ...extra }
}

function build(): OwnerHistoryService {
    return createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => studioScreen.visitId,
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
    })
}

function fieldCard(index: number): IrisAnyProposal {
    const target = characters()[index] as unknown as character
    const parsed = parseProposalArgs({ description: 'for A' }, { chaId: target.chaId, name: target.name })
    if ('error' in parsed) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotProposal(target, parsed.parsed)
    if ('error' in snapshot) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

function listCard(index: number): IrisAnyProposal {
    const target = characters()[index] as unknown as character
    const parsed = parseListArgs('alternateGreetings', { changes: [{ op: 'change', index: 0, text: 'for A' }] }, { chaId: target.chaId, name: target.name })
    if (parsed.ok === false) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotListProposal(target, parsed.parsed)
    if (snapshot.ok === false) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

const run = (service: OwnerHistoryService, card: IrisAnyProposal): Promise<IrisApplyOutcome> =>
    applyIrisProposal(card, () => true, { loadService: async () => service })

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    install([fresh('A', { name: 'Alice' }), fresh('B')])
    selIdState.selId = 0
    studioSwitch.enabled = true
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    studioSwitch.enabled = false
})

describe('apply keys on the card\'s target', () => {
    test('A1 a field card and a list card for A, with B open and holding identical values, write nothing', async () => {
        const service = build()
        const field = fieldCard(0)
        const list = listCard(0)
        selIdState.selId = 1
        expect(await run(service, field)).toEqual({ kind: 'wrong-character' })
        expect(await run(service, list)).toEqual({ kind: 'wrong-character' })
        expect(characters()[0].desc).toBe('d0')
        expect(characters()[1].desc).toBe('d0')
        expect(characters()[0].alternateGreetings).toEqual(['g0'])
        expect(characters()[1].alternateGreetings).toEqual(['g0'])
        expect(service.view(A).done).toEqual([])
    })

    test('A2 a card whose target was deleted is refused and the remaining character is unchanged', async () => {
        const service = build()
        const card = fieldCard(0)
        install([fresh('B')])
        selIdState.selId = 0
        expect(await run(service, card)).toEqual({ kind: 'wrong-character' })
        expect(characters()[0].desc).toBe('d0')
        expect(service.view(A).done).toEqual([])
    })

    test('A3 a card applies to A after the selection went away and came back', async () => {
        const service = build()
        const card = fieldCard(0)
        selIdState.selId = 1
        selIdState.selId = 0
        expect(await run(service, card)).toMatchObject({ kind: 'applied' })
        expect(characters()[0].desc).toBe('for A')
        expect(characters()[1].desc).toBe('d0')
    })

    test('A4 a card whose target is now in cold storage, or is now a group entry, is refused and nothing is written', async () => {
        const service = build()
        const card = fieldCard(0)
        characters()[0].coldstorage = true
        expect(await run(service, card)).toEqual({ kind: 'wrong-character' })
        expect(characters()[0].desc).toBe('d0')

        delete characters()[0].coldstorage
        characters()[0].type = 'group'
        expect(await run(service, card)).toEqual({ kind: 'wrong-character' })
        expect(characters()[0].desc).toBe('d0')
        expect(service.view(A).done).toEqual([])
    })
})
