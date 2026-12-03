// @vitest-environment jsdom

/**
 * T2 (#1244): the real `acc.irisPersona` row mounted in the real `SettingSelect` over a `$state` stand-in for `DBState`. Merely viewing the
 * select over an absent, or unknown, stored value shows Iris and writes nothing; a user change writes exactly the chosen value.
 * MOCKED: `alert` (`alertMd` only), `stores.svelte`, `platform` and the Iris session module (the row list imports it for its delete button).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { SettingContext } from 'src/ts/setting/types'

vi.mock(import('src/ts/alert'), () => ({
    alertMd: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { state: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/platform', () => ({
    isMobile: false,
    isTauri: false,
    isNodeServer: false,
}))
vi.mock('src/ts/iris/irisSession.svelte', () => ({ deleteAllIrisConversations: vi.fn(async () => {}) }))

import { DBState } from 'src/ts/stores.svelte'
import { accessibilitySettingsItems } from 'src/ts/setting/accessibilitySettingsData'
import SettingSelect from './SettingSelect.svelte'

const item = accessibilitySettingsItems.find((entry) => entry.id === 'acc.irisPersona')!
const ctx = {} as unknown as SettingContext

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function render(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(SettingSelect, { target, props: { item, ctx } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

const own = () => Object.hasOwn(DBState.db, 'assistantPersona')

beforeEach(() => {
    DBState.db = { irisEnabled: true } as unknown as Database
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('T2 the assistant voice select', () => {
    test('viewing it over an absent value writes nothing and shows Iris', async () => {
        const target = render()
        await Promise.resolve()
        flushSync()
        expect(own()).toBe(false)
        expect(target.querySelector('button, select, [role="combobox"]')?.textContent ?? target.textContent).toContain('Iris')
    })

    test('viewing it over an unknown stored value leaves that value untouched', async () => {
        ;(DBState.db as unknown as { assistantPersona: unknown }).assistantPersona = 'junk'
        render()
        await Promise.resolve()
        flushSync()
        expect((DBState.db as unknown as { assistantPersona: unknown }).assistantPersona).toBe('junk')
    })

    test('a stored plain voice is shown and kept, and the select lists both options', async () => {
        ;(DBState.db as unknown as { assistantPersona: unknown }).assistantPersona = 'plain'
        const target = render()
        await Promise.resolve()
        flushSync()
        expect((DBState.db as unknown as { assistantPersona: unknown }).assistantPersona).toBe('plain')
        const options = Array.from(target.querySelectorAll('option')).map((option) => option.getAttribute('value'))
        expect(options).toEqual(['iris', 'plain'])
        expect((target.querySelector('select') as HTMLSelectElement).value).toBe('plain')
    })

    test('choosing the plain option writes plain', async () => {
        const target = render()
        const select = target.querySelector('select') as HTMLSelectElement
        select.value = 'plain'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await Promise.resolve()
        flushSync()
        expect((DBState.db as unknown as { assistantPersona: unknown }).assistantPersona).toBe('plain')
    })
})
