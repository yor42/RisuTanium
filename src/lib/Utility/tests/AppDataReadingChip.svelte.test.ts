// @vitest-environment jsdom

/**
 * The "Reading {name}" chip: the live name of the bound character, a clear button that is a 44 px target with its own label,
 * nothing while the assistant does not read app data, and nothing for a binding that names no listable card.
 * REAL: the chip and the reading binding. MOCKED: DBState.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { bindAppDataReading, clearAppDataReading, readingChaId } from 'src/ts/process/utility/appDataReading.svelte'
import { makeCharacter } from 'src/ts/process/mcp/appdata/tests/fixtures'
import { DBState } from 'src/ts/stores.svelte'
import AppDataReadingChip from '../AppDataReadingChip.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(props: { shown: boolean }): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(AppDataReadingChip, { target, props }), target })
    flushSync()
    return target
}

const chip = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="utility-reading-chip"]')
const clearButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="utility-reading-chip-clear"]')
const characters = () => DBState.db.characters as unknown as Array<ReturnType<typeof makeCharacter>>

beforeEach(() => {
    DBState.db = { characters: [makeCharacter({ name: 'Alice' })] } as never
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    clearAppDataReading()
})

describe('AppDataReadingChip', () => {
    test('C T-UI1: it names the live character, follows a rename, and its clear button is a 44 px target with its own label', () => {
        bindAppDataReading(characters()[0].chaId)
        const root = open({ shown: true })
        expect(chip(root)?.textContent).toContain(fillLang(language.utility.appDataReading, { name: 'Alice' }))
        const button = clearButton(root)!
        expect(button.getAttribute('aria-label')).toBe(fillLang(language.utility.appDataReadingClear, { name: 'Alice' }))
        expect(button.className).toContain('min-h-11')
        expect(button.className).toContain('min-w-11')

        characters()[0].name = 'Alicia'
        flushSync()

        expect(chip(root)?.textContent).toContain('Alicia')
    })

    test('R T-UI1: the clear button removes the binding and the chip', () => {
        bindAppDataReading(characters()[0].chaId)
        const root = open({ shown: true })

        clearButton(root)!.click()
        flushSync()

        expect(readingChaId()).toBeNull()
        expect(chip(root)).toBeNull()
    })

    test('C: nothing shows while the assistant does not read app data, or for a binding that resolves to no card', () => {
        bindAppDataReading(characters()[0].chaId)
        expect(chip(open({ shown: false }))).toBeNull()
        clearAppDataReading()
        bindAppDataReading('no-such-card')
        expect(chip(open({ shown: true }))).toBeNull()
        clearAppDataReading()
        expect(chip(open({ shown: true }))).toBeNull()
    })
})
