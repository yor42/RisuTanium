// @vitest-environment jsdom

/**
 * The Iris limits row of the settings: two number inputs that show the effective value and refuse with a plain text.
 * REAL: the row and `irisLimits.ts` and `irisLimitsSet.ts`. MOCKED: `DBState` (a `$state` object), `requestSaveNow` (a spy) and
 * the restore flag.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    saveNow: vi.fn(),
    restoring: false,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    requestSaveNow: h.saveNow,
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/drive/restoreInProgress'), () => ({
    restoreInProgress: () => h.restoring,
}) as unknown as typeof import('src/ts/drive/restoreInProgress'))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import IrisLimitsSetting from './IrisLimitsSetting.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(IrisLimitsSetting, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const rounds = (root: HTMLElement) => root.querySelector<HTMLInputElement>('[data-testid="iris-tool-rounds-input"]')!
const cards = (root: HTMLElement) => root.querySelector<HTMLInputElement>('[data-testid="iris-card-limit-input"]')!
const roundsRefusal = (root: HTMLElement) => root.querySelector('[data-testid="iris-tool-rounds-refusal"]')
const cardsRefusal = (root: HTMLElement) => root.querySelector('[data-testid="iris-card-limit-refusal"]')

function enter(input: HTMLInputElement, value: string) {
    input.value = value
    input.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

const stored = () => DBState.db as unknown as { irisToolRounds?: unknown, irisCardLimit?: unknown, irisHigherLimits?: unknown }

beforeEach(() => {
    h.saveNow.mockReset()
    h.restoring = false
    resetPageStorageModeForTests()
    DBState.db = {} as never
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('the Iris limits row (T12)', () => {
    test('it shows 25 and 3 when nothing is saved', () => {
        const root = open()
        expect(rounds(root).value).toBe('25')
        expect(cards(root).value).toBe('3')
    })

    test('a saved 100 and 7 with the switch off show 25 and 3 and stay saved', () => {
        DBState.db = { irisToolRounds: 100, irisCardLimit: 7 } as never
        const root = open()
        expect(rounds(root).value).toBe('25')
        expect(cards(root).value).toBe('3')
        expect(stored().irisToolRounds).toBe(100)
        expect(stored().irisCardLimit).toBe(7)
    })

    test('with the switch on the saved numbers show and the ceilings follow the switch', () => {
        DBState.db = { irisToolRounds: 100, irisCardLimit: 7, irisHigherLimits: true } as never
        const root = open()
        expect(rounds(root).value).toBe('100')
        expect(cards(root).value).toBe('7')
        expect(rounds(root).max).toBe('250')
        expect(cards(root).max).toBe('10')

        DBState.db.irisHigherLimits = false
        flushSync()
        expect(rounds(root).value).toBe('25')
        expect(cards(root).value).toBe('3')
        expect(rounds(root).max).toBe('25')
        expect(cards(root).max).toBe('3')
    })

    test('a valid value is stored and a save is requested', () => {
        DBState.db = { irisHigherLimits: true } as never
        const root = open()
        enter(rounds(root), '40')
        enter(cards(root), '5')
        expect(stored().irisToolRounds).toBe(40)
        expect(stored().irisCardLimit).toBe(5)
        expect(h.saveNow).toHaveBeenCalledTimes(2)
        expect(roundsRefusal(root)).toBeNull()
        expect(cardsRefusal(root)).toBeNull()
    })

    test('above the default with the switch off is refused with the text that points at the switch, and the input is restored', () => {
        const root = open()

        enter(rounds(root), '40')
        enter(cards(root), '5')

        expect(roundsRefusal(root)?.textContent).toBe(language.iris.limits.needsOptIn(25))
        expect(cardsRefusal(root)?.textContent).toBe(language.iris.limits.needsOptIn(3))
        expect(roundsRefusal(root)?.getAttribute('role')).toBe('alert')
        expect(rounds(root).value).toBe('25')
        expect(cards(root).value).toBe('3')
        expect(stored().irisToolRounds).toBeUndefined()
        expect(stored().irisCardLimit).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test.each([['3'], ['251'], ['40.5'], ['']])('%j rounds is refused with the range text and the old value comes back', (value) => {
        DBState.db = { irisToolRounds: 30, irisHigherLimits: true } as never
        const root = open()

        enter(rounds(root), value)

        expect(roundsRefusal(root)?.textContent).toBe(language.iris.limits.outOfRange(4, 250))
        expect(roundsRefusal(root)?.textContent).toContain('from 4 to 250')
        expect(rounds(root).value).toBe('30')
        expect(stored().irisToolRounds).toBe(30)
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test.each([['0'], ['11'], ['2.5'], ['']])('%j cards is refused with the range text and the old value comes back', (value) => {
        DBState.db = { irisCardLimit: 4, irisHigherLimits: true } as never
        const root = open()

        enter(cards(root), value)

        expect(cardsRefusal(root)?.textContent).toBe(language.iris.limits.outOfRange(1, 10))
        expect(cards(root).value).toBe('4')
        expect(stored().irisCardLimit).toBe(4)
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test('a later valid value clears the refusal', () => {
        const root = open()
        enter(rounds(root), '2')
        expect(roundsRefusal(root)).not.toBeNull()

        enter(rounds(root), '10')

        expect(roundsRefusal(root)).toBeNull()
        expect(stored().irisToolRounds).toBe(10)
    })

    test('a restore in progress refuses the write and says so', () => {
        h.restoring = true
        const root = open()

        enter(rounds(root), '10')

        expect(roundsRefusal(root)?.textContent).toBe(language.iris.limits.restoring)
        expect(stored().irisToolRounds).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test('a read-only page refuses the write and says so', () => {
        setPageStorageMode({ kind: 'read-only' } as never)
        const root = open()

        enter(cards(root), '2')

        expect(cardsRefusal(root)?.textContent).toBe(language.iris.limits.readOnly)
        expect(stored().irisCardLimit).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()
    })
})

describe('E5-T17 the pending delete and create rows', () => {
    const deleteInput = (root: HTMLElement) => root.querySelector<HTMLInputElement>('[data-testid="iris-delete-limit-input"]')!
    const createInput = (root: HTMLElement) => root.querySelector<HTMLInputElement>('[data-testid="iris-create-limit-input"]')!
    const refusal = (root: HTMLElement, name: string) => root.querySelector(`[data-testid="${name}"]`)

    test('both rows show 1 when nothing is saved, with their labels', () => {
        const root = open()
        expect(deleteInput(root).value).toBe('1')
        expect(createInput(root).value).toBe('1')
        expect(root.textContent).toContain(language.settingsShellInputIrisDeleteLimit)
        expect(root.textContent).toContain(language.settingsShellInputIrisCreateLimit)
    })

    test('2 is refused without the switch with the opt-in text; 11 is refused with the range text; the input comes back', () => {
        const root = open()
        enter(deleteInput(root), '2')
        expect(refusal(root, 'iris-delete-limit-refusal')?.textContent).toBe(language.iris.limits.needsOptIn(1))
        expect(deleteInput(root).value).toBe('1')
        enter(createInput(root), '11')
        expect(refusal(root, 'iris-create-limit-refusal')?.textContent).toBe(language.iris.limits.outOfRange(1, 10))
        expect(createInput(root).value).toBe('1')
        expect((DBState.db as unknown as { irisPendingDeleteLimit?: unknown }).irisPendingDeleteLimit).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test('with the switch on a valid value is stored and a save is requested; the ceiling follows the switch', () => {
        DBState.db = { irisHigherLimits: true } as never
        const root = open()
        expect(deleteInput(root).max).toBe('10')
        enter(deleteInput(root), '4')
        enter(createInput(root), '6')
        expect((DBState.db as unknown as { irisPendingDeleteLimit?: unknown }).irisPendingDeleteLimit).toBe(4)
        expect((DBState.db as unknown as { irisPendingCreateLimit?: unknown }).irisPendingCreateLimit).toBe(6)
        expect(h.saveNow).toHaveBeenCalledTimes(2)
        DBState.db.irisHigherLimits = false
        flushSync()
        expect(deleteInput(root).value).toBe('1')
        expect(deleteInput(root).max).toBe('1')
    })
})

describe('UI2-T10 a refusal is announced and tied to its input', () => {
    const rows = [
        { name: 'iris-tool-rounds', bad: '9999', good: '30' },
        { name: 'iris-card-limit', bad: '9999', good: '4' },
        { name: 'iris-delete-limit', bad: '99', good: '3' },
        { name: 'iris-create-limit', bad: '99', good: '3' },
    ]

    test('a refused input is invalid and described by its refusal text, for all four rows; a valid value clears both', () => {
        DBState.db = { irisHigherLimits: true } as never
        const root = open()
        for (const { name, bad, good } of rows) {
            const input = root.querySelector<HTMLInputElement>(`[data-testid="${name}-input"]`)!
            expect(input.getAttribute('aria-invalid'), name).not.toBe('true')
            expect(input.hasAttribute('aria-describedby'), name).toBe(false)

            enter(input, bad)

            const span = root.querySelector<HTMLElement>(`[data-testid="${name}-refusal"]`)!
            expect(span, name).not.toBeNull()
            expect(span.id, name).not.toBe('')
            expect(input.getAttribute('aria-invalid'), name).toBe('true')
            expect(input.getAttribute('aria-describedby'), name).toBe(span.id)
            expect(span.getAttribute('role'), name).toBe('alert')

            enter(input, good)

            expect(root.querySelector(`[data-testid="${name}-refusal"]`), name).toBeNull()
            expect(input.getAttribute('aria-invalid'), name).not.toBe('true')
            expect(input.hasAttribute('aria-describedby'), name).toBe(false)
        }
    })
})