// @vitest-environment jsdom

/**
 * S-T16: the tool rounds row of the Utility screen. (G) = guard for a new rule: it fails when a scratch mutant removes the rule.
 *
 * REAL: the row and `toolRounds.ts`. MOCKED: `DBState` (a `$state` object) and `requestSaveNow` (a spy).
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
import { readToolRounds, TOOL_ROUNDS_MAX, TOOL_ROUNDS_MIN } from 'src/ts/process/utility/toolRounds'
import { DBState } from 'src/ts/stores.svelte'
import ToolRoundsSetting from '../ToolRoundsSetting.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ToolRoundsSetting, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const field = (root: HTMLElement) => root.querySelector<HTMLInputElement>('[data-testid="tool-rounds-input"]')!
const refusal = (root: HTMLElement) => root.querySelector('[data-testid="tool-rounds-refusal"]')

function enter(root: HTMLElement, value: string) {
    field(root).value = value
    field(root).dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

const stored = () => (DBState.db as unknown as { utilityToolRounds?: unknown }).utilityToolRounds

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

describe('the tool rounds row (S-T16)', () => {
    test('(G) it shows 25 when nothing is saved and 250 for a stored 400, which stays 400', () => {
        expect(field(open()).value).toBe('25')

        DBState.db = { utilityToolRounds: 400 } as never
        expect(field(open()).value).toBe('250')
        expect(stored()).toBe(400)
    })

    test('(G) a valid value is stored and a save is requested', () => {
        const root = open()

        enter(root, '40')

        expect(stored()).toBe(40)
        expect(readToolRounds(DBState.db)).toBe(40)
        expect(h.saveNow).toHaveBeenCalledTimes(1)
        expect(refusal(root)).toBeNull()
    })

    test.each([['3'], ['2'], ['251'], ['40.5'], ['']])('(G) %j is refused with the range text and the old value comes back', (value) => {
        DBState.db = { utilityToolRounds: 30 } as never
        const root = open()

        enter(root, value)

        expect(refusal(root)?.textContent).toBe(language.utility.toolRounds.outOfRange(TOOL_ROUNDS_MIN, TOOL_ROUNDS_MAX))
        expect(refusal(root)?.textContent).toContain('from 4 to 250')
        expect(refusal(root)?.getAttribute('role')).toBe('alert')
        expect(field(root).value).toBe('30')
        expect(stored()).toBe(30)
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test('(G) a later valid value clears the refusal', () => {
        const root = open()
        enter(root, '2')
        expect(refusal(root)).not.toBeNull()

        enter(root, '10')

        expect(refusal(root)).toBeNull()
        expect(stored()).toBe(10)
    })

    test('(G) a restore in progress refuses the write and says so', () => {
        h.restoring = true
        const root = open()

        enter(root, '40')

        expect(refusal(root)?.textContent).toBe(language.utility.toolRounds.restoring)
        expect(stored()).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()
    })

    test('(G) a read-only page refuses the write and says so', () => {
        setPageStorageMode({ kind: 'read-only' } as never)
        const root = open()

        enter(root, '40')

        expect(refusal(root)?.textContent).toBe(language.utility.toolRounds.readOnly)
        expect(stored()).toBeUndefined()
        expect(h.saveNow).not.toHaveBeenCalled()
    })
})
