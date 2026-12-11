// @vitest-environment happy-dom

/**
 * `CharacterLogDialog.svelte` (T3-U3): rows newest first with the app-formatted date and a kind label, the count only when a
 * row has one, the empty text for no rows, no `data-part` names, focus on Close, and Close, Back and Escape close once.
 * (N) = new behaviour with a mutant that makes the row fail; (G) = guard.
 *
 * MOCKED: `stores.svelte` (a plain `DBState`, so importing `language` starts no parser effect); the Back registry and the pattern focus helpers are real. Rows are literal `LogRowView` values; the
 * unreadable-meta case is the empty list the caller derives with `logRows` (`characterMetaLog.test.ts`). Focus and touch behave differently on a device.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { characters: [] } },
    alertStore: writable({ type: 'none', msg: '' }),
}))

import { language } from 'src/lang'
import { appDateFormat } from 'src/ts/appIntl.svelte'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import type { LogRowView } from 'src/ts/characterMetaLog'
import CharacterLogDialog from './CharacterLogDialog.svelte'

let mounted: ReturnType<typeof mount> | null = null
let target: HTMLElement
let opener: HTMLButtonElement
const onclose = vi.fn()
const showToast = vi.fn()

function open(rows: LogRowView[]): void {
    mounted = mount(CharacterLogDialog, { target, props: { name: 'Ann', rows, onclose } })
    flushSync()
}

function closeDialog(): void {
    if (mounted) {
        unmount(mounted)
        mounted = null
    }
}

const items = (): HTMLElement[] => Array.from(target.querySelectorAll<HTMLElement>('li'))
const closeButton = (): HTMLButtonElement => Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.uiCommon.close)!

beforeEach(() => {
    onclose.mockClear()
    showToast.mockClear()
    resetBackHandlersForTests()
    installBackGuard({ showToast })
    target = document.createElement('div')
    document.body.appendChild(target)
    opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
})

afterEach(() => {
    closeDialog()
    target.remove()
    document.body.replaceChildren()
    resetBackHandlersForTests()
})

describe('CharacterLogDialog', () => {
    test('(N) T3-U3 rows show newest first with the formatted date and the kind label', () => {
        open([{ time: 3_000_000, kind: 'trash' }, { time: 2_000_000, kind: 'avatar' }, { time: 1_000_000, kind: 'new' }])
        const rows = items()
        expect(rows).toHaveLength(3)
        expect(rows[0].textContent).toContain(language.charLogTrash)
        expect(rows[1].textContent).toContain(language.charLogAvatar)
        expect(rows[2].textContent).toContain(language.charLogNew)
        const stamp = appDateFormat({ dateStyle: 'medium', timeStyle: 'short' }).format(3_000_000)
        expect(rows[0].textContent).toContain(stamp)
        expect(target.querySelector('h2')?.textContent).toBe(language.charLogTitle('Ann'))
    })

    test('(N) T3-U3 an unknown kind shows the other-change label', () => {
        open([{ time: 5, kind: 'other' }])
        expect(items()[0].textContent).toContain(language.charLogOther)
    })

    test('(N) T3-U3 the count shows only for a row that has one', () => {
        open([{ time: 20, kind: 'import', count: 3 }, { time: 10, kind: 'new' }])
        const rows = items()
        expect(rows[0].textContent).toContain(language.charLogCount(3))
        expect(rows[1].textContent).not.toContain(language.charLogCount(3))
        expect(rows[1].textContent).not.toContain('·')
    })

    test('(N) T3-U3 no rows (also an unreadable meta) show the empty text and no list', () => {
        open([])
        expect(target.textContent).toContain(language.charLogEmpty)
        expect(items()).toHaveLength(0)
    })

    test('(N) T3-U3 the dialog carries no data-part names, is modal and starts focus on Close', () => {
        open([{ time: 1, kind: 'new' }])
        expect(target.querySelector('[data-part]')).toBeNull()
        const dialog = target.querySelector('[role="dialog"]')
        expect(dialog?.getAttribute('aria-modal')).toBe('true')
        expect(document.activeElement).toBe(closeButton())
    })

    test('(N) T3-U3 Close closes once and focus returns to the opener', () => {
        open([])
        closeButton().click()
        expect(onclose).toHaveBeenCalledTimes(1)
        closeDialog()
        expect(document.activeElement).toBe(opener)
    })

    test('(N) T3-U3 Escape closes once', () => {
        open([])
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        flushSync()
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('(N) T3-U3 Back closes without the quit warning; the next Back is the quit guard', () => {
        open([])
        expect(window.__risuTaniumBack?.()).toBe(true)
        flushSync()
        expect(onclose).toHaveBeenCalledTimes(1)
        expect(showToast).not.toHaveBeenCalled()
        closeDialog()
        expect(window.__risuTaniumBack?.()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
    })
})
