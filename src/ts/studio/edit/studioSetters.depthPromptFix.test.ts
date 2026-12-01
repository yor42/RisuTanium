// @vitest-environment jsdom
// The depth prompt stored with a missing or non-string `prompt`, or inside a damaged container, is edited through the
// restore slot of its base row: the edit lands, one history step records the stored reading, and undo puts the stored form
// back (a missing key is deleted again, a foreign value comes back as its plain JSON copy, a replaced damaged container is
// not restored and its undo leaves `{depth: 0}`). The service, setters and model are real over the memory store double;
// the character is a raw object with no defaults applied.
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
import { COALESCE_MS, parseOwnerRecord } from 'src/ts/studio/history/historyModel'
import { createOwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { readBack } from 'src/ts/studio/history/tests/s1Records.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { liveCharacter, makeCharacter, putCharacter } from 'src/ts/studio/history/tests/objService.test-helpers'
import {
    ABSENT,
    DEPTH_SLOT,
    depthAbsentEditStep,
    depthForeignEditStep,
    depthRecordOf,
    fieldStep,
    foreignOf,
    restorePointOf,
    textOf,
} from 'src/ts/studio/history/tests/depthPromptFix.records.test-helpers'

const NONE = Symbol('absent')
type Stored = unknown | typeof NONE

function setup(stored: Stored) {
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
    const holder: Record<string, unknown> = { ...makeCharacter(), name: 'Alice', viewScreen: 'none', type: 'character' }
    if (stored !== NONE) {
        holder.depth_prompt = stored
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
    const depthNow = () => (liveCharacter() as unknown as Record<string, unknown>).depth_prompt
    return { key, clock, service, depthNow }
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('R1: an edit of the depth prompt over a missing or non-string prompt undoes and redoes exactly', () => {
    // Regression reproducer: on the base the path refuses a missing key and reads a non-string as absent, so the edit is
    // refused `precondition`.
    test('S1: a missing prompt key is edited in place, and undo deletes it again leaving depth alone', async () => {
        const { key, clock, service, depthNow } = setup({ depth: 3 })
        await service.whenReady(key)
        expect(service.editText(key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        expect(depthNow()).toStrictEqual({ depth: 3, prompt: 'x' })
        expect(h.marks).toBeGreaterThan(0)
        expect(service.view(key).done[0].ops).toEqual([{ op: 'set', path: DEPTH_SLOT, before: ABSENT, after: textOf('x') }])

        clock.tick(60_000)
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect(depthNow()).toStrictEqual({ depth: 3 })
        expect(depthNow()).not.toHaveProperty('prompt')

        expect(service.redo(key)).toMatchObject({ ok: true })
        expect(depthNow()).toStrictEqual({ depth: 3, prompt: 'x' })
    })

    test.each([['number', 5], ['null', null], ['object', { a: 1 }], ['array', ['x']], ['boolean', true]] as const)(
        'S2: a stored %s prompt is overwritten, and undo puts it back exactly',
        async (_name, stored) => {
            const { key, clock, service, depthNow } = setup({ depth: 3, prompt: clone(stored) })
            await service.whenReady(key)
            expect(service.editText(key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
            expect(depthNow()).toStrictEqual({ depth: 3, prompt: 'x' })

            clock.tick(60_000)
            expect(service.undo(key)).toMatchObject({ ok: true })
            expect(depthNow()).toStrictEqual({ depth: 3, prompt: stored })

            expect(service.redo(key)).toMatchObject({ ok: true })
            expect(depthNow()).toStrictEqual({ depth: 3, prompt: 'x' })
        },
    )
})

describe('R2: two typing writes over a stored 5 make one step with a foreign before', () => {
    // Regression reproducer: the first write is refused on the base.
    test('one undo puts 5 back', async () => {
        const { key, clock, service, depthNow } = setup({ depth: 3, prompt: 5 })
        await service.whenReady(key)
        expect(service.editText(key, DEPTH_SLOT, 'a', 'typing')).toEqual({ ok: true })
        await clock.advance(COALESCE_MS / 4)
        expect(service.editText(key, DEPTH_SLOT, 'ab', 'typing')).toEqual({ ok: true })
        const done = service.view(key).done
        expect(done).toHaveLength(1)
        expect(done[0].ops).toEqual([{ op: 'set', path: DEPTH_SLOT, before: foreignOf(5), after: textOf('ab') }])
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect(depthNow()).toStrictEqual({ depth: 3, prompt: 5 })
    })
})

describe('R3: a damaged container is replaced by a fresh one and its undo leaves depth only', () => {
    // Regression reproducer (maintainer ruling on a replaced damaged container): refused `precondition` on the base.
    test.each([['string', 'str'], ['array', []], ['number', 5], ['boolean', false]] as const)(
        'container %s: the edit lands, undo leaves {depth:0}, redo gives {depth:0,prompt:x}',
        async (_name, stored) => {
            const { key, clock, service, depthNow } = setup(clone(stored))
            await service.whenReady(key)
            expect(service.editText(key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
            expect(depthNow()).toStrictEqual({ depth: 0, prompt: 'x' })

            clock.tick(60_000)
            expect(service.undo(key)).toMatchObject({ ok: true })
            expect(depthNow()).toStrictEqual({ depth: 0 })

            expect(service.redo(key)).toMatchObject({ ok: true })
            expect(depthNow()).toStrictEqual({ depth: 0, prompt: 'x' })
        },
    )
})

describe('G1 (guard: passes before and after): an absent or null container is seeded, and undo leaves the seeded prompt', () => {
    test.each([['absent', NONE], ['null', null]] as const)('%s container', async (_name, stored) => {
        const { key, clock, service, depthNow } = setup(stored)
        await service.whenReady(key)
        expect(service.editText(key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        expect(depthNow()).toStrictEqual({ depth: 0, prompt: 'x' })
        expect(liveCharacter()).not.toHaveProperty(['depth_prompt.prompt'])

        clock.tick(60_000)
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect(depthNow()).toStrictEqual({ depth: 0, prompt: '' })
        expect(liveCharacter()).not.toHaveProperty(['depth_prompt.prompt'])
    })
})

describe('P1 (record shape guard): the real producer writes exactly the literal records', () => {
    // Fails before only because the slot is the base path there; it pins the record shape, so it is no reproducer.
    test('an edit over a missing prompt and over a stored 5 write the literal step and restore point', async () => {
        const absent = setup({ depth: 3 })
        await absent.service.whenReady(absent.key)
        expect(absent.service.editText(absent.key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        const absentStep = absent.service.view(absent.key).done[0]
        expect({ label: absentStep.label, ops: absentStep.ops }).toEqual({ label: depthAbsentEditStep().label, ops: depthAbsentEditStep().ops })
        expect(absent.service.view(absent.key).restore?.fields).toEqual(restorePointOf(DEPTH_SLOT, ABSENT, textOf('x')).fields)

        const foreign = setup({ depth: 3, prompt: 5 })
        await foreign.service.whenReady(foreign.key)
        expect(foreign.service.editText(foreign.key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        const foreignStep = foreign.service.view(foreign.key).done[0]
        expect({ label: foreignStep.label, ops: foreignStep.ops }).toEqual({ label: depthForeignEditStep().label, ops: depthForeignEditStep().ops })
        expect(foreign.service.view(foreign.key).restore?.fields).toEqual(restorePointOf(DEPTH_SLOT, foreignOf(5), textOf('x')).fields)
    })

    test('the producer literals are the fix path: step label and restore key name it', () => {
        expect(DEPTH_SLOT).not.toBe('depth_prompt.prompt')
        expect(DEPTH_SLOT).toBe('depthPromptFix')
        expect(depthAbsentEditStep().label).toEqual({ kind: 'field', field: 'depthPromptFix' })
    })

    test.each([['missing prompt', { depth: 3 }], ['stored 5', { depth: 3, prompt: 5 }]] as const)('a real step over a %s round-trips through the strict reader', async (_name, stored) => {
        const { key, service } = setup(stored)
        await service.whenReady(key)
        expect(service.editText(key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        const view = service.view(key)
        expect(view.done).toHaveLength(1)
        const record = { ownerKey: key, touchedAt: 1, done: [view.done[0]], undone: [], deleted: [], restore: view.restore }
        expect(readBack(record)).toEqual(record)
    })
})

describe('G4 (guard: passes before and after): a string wrapped as foreign on the depth path is refused', () => {
    test('the parser rejects the record', () => {
        const wrapped = fieldStep('p:1', DEPTH_SLOT, { had: 'foreign', value: 'text' } as never, textOf('x'))
        expect(parseOwnerRecord(JSON.parse(JSON.stringify(depthRecordOf([wrapped]))), characterOwnerKey('c1'))).toBeNull()
    })
})

describe('RP: the restore point keyed by the depth path restores the stored form', () => {
    // Regression reproducer: on the base the first edit is refused, so no restore point holds the key.
    test('an edit over {depth:3} is restored by deleting prompt; over a stored 5 by putting 5 back; over a damaged container leaves {depth:0}', async () => {
        const absent = setup({ depth: 3 })
        await absent.service.whenReady(absent.key)
        expect(absent.service.editText(absent.key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        expect(Object.keys(absent.service.view(absent.key).restore?.fields ?? {})).toEqual([DEPTH_SLOT])
        expect(absent.service.restore(absent.key, new Set())).toMatchObject({ ok: true })
        expect(absent.depthNow()).toStrictEqual({ depth: 3 })

        const foreign = setup({ depth: 3, prompt: 5 })
        await foreign.service.whenReady(foreign.key)
        expect(foreign.service.editText(foreign.key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        expect(foreign.service.view(foreign.key).restore?.fields[DEPTH_SLOT]).toEqual({ before: foreignOf(5), last: textOf('x') })
        expect(foreign.service.restore(foreign.key, new Set())).toMatchObject({ ok: true })
        expect(foreign.depthNow()).toStrictEqual({ depth: 3, prompt: 5 })

        const damaged = setup('str')
        await damaged.service.whenReady(damaged.key)
        expect(damaged.service.editText(damaged.key, DEPTH_SLOT, 'x', 'single')).toEqual({ ok: true })
        expect(damaged.service.restore(damaged.key, new Set())).toMatchObject({ ok: true })
        expect(damaged.depthNow()).toStrictEqual({ depth: 0 })
    })
})
