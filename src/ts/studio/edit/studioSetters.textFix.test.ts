// @vitest-environment jsdom
// The five prompt texts (systemPrompt, replaceGlobalNote, additionalText, personality, scenario) stored absent or as a
// non-string are edited through their `<base>Fix` row: the edit lands, one history step records the stored reading, and
// undo puts the stored form back exactly (an absent key is deleted again, a foreign value comes back as its plain JSON
// copy). The service, setters and model are real over the memory store double; the character is a raw object with no
// defaults applied, so an absent key stays absent.
import { describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))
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

import { selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { restoreSlotOf } from 'src/ts/studio/history/fieldAccess'
import { COALESCE_MS, parseOwnerRecord } from 'src/ts/studio/history/historyModel'
import { createOwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { readBack } from 'src/ts/studio/history/tests/s1Records.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { liveCharacter, makeCharacter, putCharacter } from 'src/ts/studio/history/tests/objService.test-helpers'
import {
    ABSENT,
    absentEditStep,
    asPath,
    fieldStep,
    fixOf,
    foreignEditStep,
    foreignOf,
    recordOf,
    restorePointOf,
    TEXT_FIX_BASES,
    textOf,
    type TextFixBase,
} from 'src/ts/studio/history/tests/textFix.records.test-helpers'

const NONE = Symbol('absent')
type Stored = unknown | typeof NONE

const STATES: readonly (readonly [string, Stored])[] = [
    ['absent', NONE],
    ['number', 5],
    ['object', { a: 1 }],
    ['array', ['x']],
    ['null', null],
    ['boolean', true],
]

function setup(base: TextFixBase, stored: Stored) {
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
    const holder: Record<string, unknown> = { ...makeCharacter(), name: 'Alice', viewScreen: 'none', type: 'character' }
    if (stored !== NONE) {
        holder[base] = stored
    }
    putCharacter(holder)
    const key = characterOwnerKey('A')
    const clock = createFakeClock(1000)
    const shared = new Map<string, string>()
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ shared }),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
    })
    const holderNow = () => liveCharacter() as unknown as Record<string, unknown>
    return { key, clock, service, holderNow }
}

describe('T733-R2: an edit of each prompt text over each stored state undoes and redoes exactly', () => {
    // Regression reproducer: on the base the five paths are keep/not editable when absent, so the edit is refused.
    for (const base of TEXT_FIX_BASES) {
        test.each(STATES)(`${base} stored as %s`, async (_name, stored) => {
            const { key, clock, service, holderNow } = setup(base, stored)
            await service.whenReady(key)
            const slot = restoreSlotOf(asPath(base))

            expect(service.editText(key, slot, 'x', 'single')).toEqual({ ok: true })
            expect(holderNow()[base]).toBe('x')
            expect(h.marks).toBeGreaterThan(0)

            clock.tick(60_000)
            expect(service.undo(key)).toMatchObject({ ok: true })
            if (stored === NONE) {
                expect(holderNow()).not.toHaveProperty(base)
            } else {
                expect(holderNow()[base]).toStrictEqual(stored)
            }

            expect(service.redo(key)).toMatchObject({ ok: true })
            expect(holderNow()[base]).toBe('x')
        })
    }

    test('two typing writes over a stored 5 make one step with a foreign before, and one undo puts 5 back', async () => {
        const { key, clock, service, holderNow } = setup('systemPrompt', 5)
        await service.whenReady(key)
        const slot = restoreSlotOf(asPath('systemPrompt'))
        expect(service.editText(key, slot, 'a', 'typing')).toEqual({ ok: true })
        await clock.advance(COALESCE_MS / 4)
        expect(service.editText(key, slot, 'ab', 'typing')).toEqual({ ok: true })
        const done = service.view(key).done
        expect(done).toHaveLength(1)
        expect(done[0].ops).toEqual([{ op: 'set', path: fixOf('systemPrompt'), before: foreignOf(5), after: textOf('ab') }])
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect(holderNow().systemPrompt).toBe(5)
    })
})

describe('T733-PROD: the real producer writes exactly the literal records', () => {
    test('an edit over an absent key and over a stored 5 write the literal step and restore point', async () => {
        const absent = setup('systemPrompt', NONE)
        await absent.service.whenReady(absent.key)
        expect(absent.service.editText(absent.key, fixOf('systemPrompt'), 'x', 'single')).toEqual({ ok: true })
        const absentStep = absent.service.view(absent.key).done[0]
        expect({ label: absentStep.label, ops: absentStep.ops }).toEqual({ label: absentEditStep().label, ops: absentEditStep().ops })
        expect(absent.service.view(absent.key).restore?.fields).toEqual(restorePointOf(fixOf('systemPrompt'), ABSENT, textOf('x')).fields)

        const foreign = setup('systemPrompt', 5)
        await foreign.service.whenReady(foreign.key)
        expect(foreign.service.editText(foreign.key, fixOf('systemPrompt'), 'x', 'single')).toEqual({ ok: true })
        const foreignStep = foreign.service.view(foreign.key).done[0]
        expect({ label: foreignStep.label, ops: foreignStep.ops }).toEqual({ label: foreignEditStep().label, ops: foreignEditStep().ops })
        expect(foreign.service.view(foreign.key).restore?.fields).toEqual(restorePointOf(fixOf('systemPrompt'), foreignOf(5), textOf('x')).fields)
    })
})

describe('T733-R3: the Fix records persist and read back equal', () => {
    // Regression reproducer: on the base no step is recorded, so the stored record holds no step to compare.
    test.each([['absent', NONE], ['stored 5', 5]] as const)('a real step over %s round-trips through the strict reader', async (_name, stored) => {
        const { key, service } = setup('personality', stored)
        await service.whenReady(key)
        expect(service.editText(key, fixOf('personality'), 'x', 'single')).toEqual({ ok: true })
        const view = service.view(key)
        expect(view.done).toHaveLength(1)
        const record = { ownerKey: key, touchedAt: 1, done: [view.done[0]], undone: [], deleted: [], restore: view.restore }
        expect(readBack(record)).toEqual(record)
    })
})

describe('T733-G3: a string wrapped as foreign on a Fix path is refused (compatibility guard: passes before and after)', () => {
    test('the parser rejects the record', () => {
        const wrapped = fieldStep('p:1', fixOf('systemPrompt'), { had: 'foreign', value: 'text' } as never, textOf('x'))
        expect(parseOwnerRecord(JSON.parse(JSON.stringify(recordOf([wrapped]))), characterOwnerKey('c1'))).toBeNull()
    })
})

describe('T733-RP: the restore point keyed by the Fix path restores the stored form', () => {
    // Regression reproducer: on the base the first edit is refused, so no restore point holds the Fix key.
    test.each(['systemPrompt', 'personality'] as const)('%s: an edit from an absent key is restored by deleting it; from a stored 5 by putting 5 back', async (base) => {
        const absent = setup(base, NONE)
        await absent.service.whenReady(absent.key)
        expect(absent.service.editText(absent.key, fixOf(base), 'x', 'single')).toEqual({ ok: true })
        expect(Object.keys(absent.service.view(absent.key).restore?.fields ?? {})).toEqual([fixOf(base)])
        expect(absent.service.restore(absent.key, new Set())).toMatchObject({ ok: true })
        expect(absent.holderNow()).not.toHaveProperty(base)

        const foreign = setup(base, 5)
        await foreign.service.whenReady(foreign.key)
        expect(foreign.service.editText(foreign.key, fixOf(base), 'x', 'single')).toEqual({ ok: true })
        expect(foreign.service.view(foreign.key).restore?.fields[fixOf(base)]).toEqual({ before: foreignOf(5), last: textOf('x') })
        expect(foreign.service.restore(foreign.key, new Set())).toMatchObject({ ok: true })
        expect(foreign.holderNow()[base]).toBe(5)
    })
})
