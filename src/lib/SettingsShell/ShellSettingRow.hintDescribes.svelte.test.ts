// @vitest-environment jsdom

/**
 * The hint under a registry row describes the control: the select's `aria-describedby` lists its own label first (TalkBack speaks only the
 * description) and then the hint element's id, and no id in it dangles. Regression reproducer: on the old wiring the hint had no id and the
 * select described only itself, so the hint was never read with the control.
 * MOCKED: `alert` (`alertMd` only), `stores.svelte`, `platform` and the Iris session module (the persona row list imports it).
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
import ShellSettingRow from './ShellSettingRow.svelte'

const item = accessibilitySettingsItems.find((entry) => entry.id === 'acc.irisPersona')!
let ctx: SettingContext

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function render(hintKey: string | undefined): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ShellSettingRow, { target, props: { id: 'acc.irisPersona', ctx, item, hintKey } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

beforeEach(() => {
    DBState.db = { irisEnabled: true } as unknown as Database
    ctx = { db: DBState.db } as unknown as SettingContext
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('the persona select and its hint', () => {
    test('the select is described by its label and then by the hint element', () => {
        const target = render('settingsShellInputIrisPersonaHint')
        const select = target.querySelector('select')!
        const hint = target.querySelector('[data-part="settings-row-hint"]')!
        expect(hint.id).not.toBe('')
        const ids = select.getAttribute('aria-describedby')!.split(' ')
        expect(ids).toEqual([select.getAttribute('aria-labelledby'), hint.id])
        for (const id of ids) expect(target.querySelector(`[id="${id}"]`)).not.toBeNull()
        expect(hint.textContent!.trim()).not.toBe('')
    })

    test('a row without a hint describes the select by its label alone', () => {
        const target = render(undefined)
        const select = target.querySelector('select')!
        expect(select.getAttribute('aria-describedby')).toBe(select.getAttribute('aria-labelledby'))
    })
})
