// @vitest-environment jsdom

/**
 * The persona picker with 200 personas, as the composer tab's menu and as a dialog sheet: only the rows near the view are
 * in the page and ask for their picture, the chosen persona has the focus on opening wherever it is, and the arrow keys
 * walk the whole list. REAL: PersonaSheet, ShellSheet. MOCKED: stores, the image lookups; layout is faked the way the
 * other window tests do. "regression reproducer:" titles fail against the picker that mounted every row; "guard:" titles
 * hold what it already did.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetBackHandlersForTests } from '../../ts/backHandlers'
import { DBState } from '../../ts/stores.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'

const COUNT = 200
// Every row that asks for a picture hands its request to `warnOnReject`. The lookups behind it are not counted: under vitest
// several first imports of one mocked module at the same time do not all settle.
const asked = vi.hoisted(() => vi.fn())
vi.mock('../../ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const DBState = $state({ db: {} as Record<string, unknown> })
    const selIdState = $state({ selId: 0 })
    return { DBState, selIdState, SettingsMenuIndex: writable(-1), settingsOpen: writable(false) }
})
vi.mock('../../ts/media/charImageLookups', () => ({ createCharImageLookups: () => ({ get: async () => null, getIf: vi.fn(), dispose: vi.fn() }) }))
vi.mock('../../ts/warnOnReject', () => ({ warnOnReject: (_label: string, request: Promise<unknown>) => { asked(); return request } }))

import PersonaSheet from './PersonaSheet.svelte'

let mounted: { app: ReturnType<typeof mount>, target: HTMLElement } | null = null
let opener: HTMLButtonElement

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function show(variant: 'dropup' | 'sheet', bound = ''): Promise<HTMLElement> {
    DBState.db = {
        characters: [{ chaId: 'c', name: 'Character', chatPage: 0, chats: [{ id: 'chat', message: [], bindedPersona: bound }] }],
        personas: Array.from({ length: COUNT }, (_, index) => ({ id: `p${index}`, name: `Persona ${index}`, icon: `icon-${index}.webp` })),
        selectedPersona: 0, username: 'Persona 0', userIcon: '',
    } as never
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted = { app: mount(PersonaSheet, { target, props: { open: true, variant, opener, background: [], onclose: () => {} } }), target }
    await settle()
    return target
}

const rows = (target: HTMLElement) => Array.from(target.querySelectorAll<HTMLElement>('[data-window-key] [data-part="chat-sheet-item"]'))
const nameOf = (row: Element | null) => row?.querySelector('.text > span')?.textContent?.trim() ?? row?.textContent?.trim()
const focused = () => nameOf(document.activeElement)
function press(key: string): void {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

beforeEach(() => {
    asked.mockClear()
    opener = document.createElement('button')
    document.body.appendChild(opener)
    setWindowGeometryForTests({
        rectOf: () => ({ top: 0, height: 600 }),
        viewport: () => 600,
        scrollBy: () => {},
        schedule: (callback) => { callback(); return () => {} },
    })
})

afterEach(async () => {
    if (mounted) await unmount(mounted.app)
    mounted = null
    document.body.innerHTML = ''
    resetBackHandlersForTests()
    setWindowGeometryForTests(undefined)
})

describe.each(['dropup', 'sheet'] as const)('the windowed persona picker (%s)', (variant) => {
    test('regression reproducer: 200 personas mount only the rows near the view, and only those ask for a picture', async () => {
        const target = await show(variant)
        const count = rows(target).length
        expect(count).toBeGreaterThan(0)
        expect(count).toBeLessThan(50)
        expect(asked).toHaveBeenCalledTimes(count)
    })

    test('the chosen persona far down the list is mounted, marked and focused when the picker opens', async () => {
        const target = await show(variant, 'p150')
        expect(focused()).toBe('Persona 150')
        const attribute = variant === 'dropup' ? 'aria-checked' : 'aria-pressed'
        expect(Array.from(target.querySelectorAll(`[${attribute}="true"]`)).map(nameOf)).toEqual(['Persona 150'])
        expect(target.querySelectorAll('[data-sheet-initial]')).toHaveLength(1)
    })

    test('regression reproducer: a page that takes no focus at the moment the picker opens (an overlay sidebar is closing) still ends on the chosen persona', async () => {
        const focus = HTMLElement.prototype.focus
        let inert = true
        const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
            if (!inert) focus.call(this, options)
        })
        try {
            const opening = show(variant, 'p150')
            flushSync()
            inert = false
            await opening
            expect(focused()).toBe('Persona 150')
        } finally {
            spy.mockRestore()
        }
    })
})

describe('the menu', () => {
    test('guard: one entry per key press through every persona, wrapping at both ends, without waiting between presses', async () => {
        await show('dropup')
        const seen: (string | undefined)[] = []
        for (let step = 0; step < COUNT + 2; step++) {
            press('ArrowDown')
            seen.push(focused())
        }
        expect(seen).toEqual([...Array.from({ length: COUNT }, (_, index) => `Persona ${index}`), 'Persona settings', 'Persona 0'])
    })

    test('guard: ArrowUp from the settings entry goes to the last persona, and End and Home reach both ends', async () => {
        const target = await show('dropup')
        press('End')
        expect(focused()).toBe('Persona settings')
        press('ArrowUp')
        expect(focused()).toBe(`Persona ${COUNT - 1}`)
        await settle()
        expect(focused()).toBe(`Persona ${COUNT - 1}`)
        press('Home')
        expect(document.activeElement).toBe(target.querySelector('[role="menuitemradio"]'))
    })

    test('regression reproducer: every entry says its place among all entries, and the list elements add no list to the menu', async () => {
        const target = await show('dropup')
        const entries = Array.from(target.querySelectorAll<HTMLElement>('[role^="menuitem"]'))
        expect(entries.every((entry) => entry.getAttribute('aria-setsize') === String(COUNT + 2))).toBe(true)
        expect(entries[0].getAttribute('aria-posinset')).toBe('1')
        expect(rows(target)[0].getAttribute('aria-posinset')).toBe('2')
        expect(entries.at(-1)!.getAttribute('aria-posinset')).toBe(String(COUNT + 2))
        expect(target.querySelector('ul')!.getAttribute('role')).toBe('none')
        expect(target.querySelector('[role="list"], [role="listitem"]')).toBeNull()
    })
})

describe('the sheet', () => {
    test('guard: Shift+Tab from the first control reaches the last persona', async () => {
        const target = await show('sheet')
        target.querySelector<HTMLElement>('[data-part="chat-sheet-item"]')!.focus()
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
        expect(focused()).toBe(`Persona ${COUNT - 1}`)
    })
})
