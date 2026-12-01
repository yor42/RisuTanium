// @vitest-environment jsdom
// The first message and the example message stored absent or as a non-string are edited through their fix row: the edit
// lands, one history step records the stored reading, and undo puts the stored form back exactly (an absent key is deleted
// again, a foreign value comes back as its plain JSON copy). The service, setters and model are real over the memory store
// double; the character is a raw object with no defaults applied, so an absent key stays absent.
// R1/R2/RP are regression reproducers: on the base the edit path is the frozen base row, which refuses an absent or
// foreign reading. P1/P2/G-SW/MIX are compatibility guards of the record shapes and of the swap precondition.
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
import { createOwnerHistoryService } from '../ownerHistory.svelte'
import { characterOwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import { liveCharacter, makeCharacter, putCharacter } from './objService.test-helpers'
import { ABSENT, EX_SLOT, FM_SLOT, GREETING_BASES, fieldStep, foreignOf, slotOfBase, textOf, type GreetingBase } from './greetingFix.records.test-helpers'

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

function setup(base: GreetingBase, stored: Stored, extra: Record<string, unknown> = {}) {
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
    const holder: Record<string, unknown> = { ...makeCharacter(), name: 'Alice', viewScreen: 'none', type: 'character', ...extra }
    if (stored === NONE) {
        delete holder[base]
    } else {
        holder[base] = stored
    }
    putCharacter(holder)
    const key = characterOwnerKey('A')
    const clock = createFakeClock(1000)
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ shared: new Map<string, string>() }),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
    })
    const holderNow = () => liveCharacter() as unknown as Record<string, unknown>
    return { key, clock, service, holderNow }
}

describe('R1/R2: an edit of each greeting text over each stored state undoes and redoes exactly', () => {
    for (const base of GREETING_BASES) {
        test.each(STATES)(`${base} stored as %s`, async (_name, stored) => {
            const { key, clock, service, holderNow } = setup(base, stored)
            await service.whenReady(key)

            expect(service.editText(key, slotOfBase(base), 'x', 'single')).toEqual({ ok: true })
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
})

describe('RP: the first edit gives the restore point the slot key', () => {
    for (const base of GREETING_BASES) {
        test(`${base}: restore.fields holds the slot with the stored reading, and restoring puts the stored form back`, async () => {
            const { key, service, holderNow } = setup(base, 5)
            await service.whenReady(key)
            expect(service.editText(key, slotOfBase(base), 'x', 'single')).toEqual({ ok: true })
            const fields = service.view(key).restore?.fields
            expect(fields?.[slotOfBase(base)]).toEqual({ before: foreignOf(5), last: textOf('x') })
            expect(service.restore(key, new Set())).toMatchObject({ ok: true })
            expect(holderNow()[base]).toBe(5)
        })
    }
})

describe('P1: the real service writes the literal step and restore key', () => {
    for (const base of GREETING_BASES) {
        test.each([['absent', NONE, ABSENT], ['5', 5, foreignOf(5)]] as const)(`${base} over %s`, async (_name, stored, reading) => {
            const { key, service } = setup(base, stored)
            await service.whenReady(key)
            expect(service.editText(key, slotOfBase(base), 'x', 'single')).toEqual({ ok: true })
            const step = service.view(key).done[0]
            const literal = fieldStep(step.id, slotOfBase(base), reading, textOf('x'), step.at)
            expect(step).toEqual(literal)
            expect(service.view(key).restore?.fields[slotOfBase(base)]).toEqual({ before: reading, last: textOf('x') })
        })
    }
})

describe('P2: a swap over a string first message records the slot in its restore point', () => {
    test('the restore key is the slot and a base key is never written', async () => {
        const { key, service, holderNow } = setup('firstMessage', 'M', { alternateGreetings: ['g0', 'g1', 'g2'] })
        await service.whenReady(key)
        expect(service.greetingSwapWithMain(key, 1)).toEqual({ ok: true })
        expect(holderNow().firstMessage).toBe('g1')
        const fields = service.view(key).restore?.fields ?? {}
        expect(Object.keys(fields)).toContain(FM_SLOT)
        expect(Object.keys(fields)).not.toContain('firstMessage')
        expect(service.restore(key, new Set())).toMatchObject({ ok: true })
        expect(holderNow().firstMessage).toBe('M')
        expect(holderNow().alternateGreetings).toEqual(['g0', 'g1', 'g2'])
    })
})

describe('G-SW: a swap stays refused while the first message is absent or not a string', () => {
    test.each(STATES.filter(([name]) => name !== 'boolean' && name !== 'object'))('first message %s', async (_name, stored) => {
        const { key, service, holderNow } = setup('firstMessage', stored, { alternateGreetings: ['g0', 'g1'] })
        await service.whenReady(key)
        const before = JSON.stringify(holderNow())
        expect(service.greetingSwapWithMain(key, 0)).toEqual({ ok: false, reason: 'precondition' })
        expect(JSON.stringify(holderNow())).toBe(before)
        expect(service.view(key).done).toHaveLength(0)
    })
})

describe('MIX: an edit through the slot and a swap on one first message undo and redo whole', () => {
    test('edit, swap, undo twice, redo twice', async () => {
        const { key, clock, service, holderNow } = setup('firstMessage', NONE, { alternateGreetings: ['g0', 'g1'] })
        await service.whenReady(key)
        expect(service.editText(key, FM_SLOT, 'M', 'single')).toEqual({ ok: true })
        clock.tick(60_000)
        expect(service.greetingSwapWithMain(key, 1)).toEqual({ ok: true })
        expect(holderNow().firstMessage).toBe('g1')
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect(holderNow().firstMessage).toBe('M')
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect(holderNow()).not.toHaveProperty('firstMessage')
        expect(service.redo(key)).toMatchObject({ ok: true })
        expect(service.redo(key)).toMatchObject({ ok: true })
        expect(holderNow().firstMessage).toBe('g1')
        expect(holderNow().alternateGreetings).toEqual(['g0', 'M'])
    })
})

describe('slots', () => {
    test('the example slot is its own path', () => {
        expect(EX_SLOT).not.toBe(FM_SLOT)
    })
})
