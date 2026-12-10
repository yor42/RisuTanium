// @vitest-environment happy-dom

/**
 * `CharacterMemoDialog.svelte` (U-10): the help line shows once, Close, Back and Escape commit the text then close, and an
 * unmount commits what is pending and unregisters everything it registered. (N) = new behaviour with a mutant that makes the
 * row fail; (G) = guard.
 *
 * MOCKED: `stores.svelte` (a plain `DBState`), `globalApi.svelte` (the save request is a spy), `alert`, the unreadable notice
 * and the draft flush. The controller, the meta writers, the Back registry and the leave-flush registry are real. Focus and
 * the touch keyboard behave differently on a device.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { requestSaveNow, announceCharMetaUnreadable } = vi.hoisted(() => ({ requestSaveNow: vi.fn(), announceCharMetaUnreadable: vi.fn() }))

vi.mock('src/ts/globalApi.svelte', () => ({
    requestSaveNow,
    hasUnsavedSaveMarks: vi.fn(() => false),
    requestNetSweep: vi.fn(),
}))
vi.mock('src/ts/alert', () => ({ alertNormal: vi.fn(), alertError: vi.fn() }))
vi.mock('src/ts/characterMetaNotice', () => ({ announceCharMetaUnreadable }))
vi.mock('src/ts/draftContentOrphanGate', () => ({ flushPersistedDrafts: vi.fn(() => false) }))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { characters: [{ chaId: 'A' }] } },
    alertStore: writable({ type: 'none', msg: '' }),
}))

import { language } from 'src/lang'
import { MEMO_MAX, readCharMeta } from 'src/ts/characterMeta'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { flushPageBeforeLeaving } from 'src/ts/process/saveOnHide'
import { DBState } from 'src/ts/stores.svelte'
import CharacterMemoDialog from './CharacterMemoDialog.svelte'

const host = DBState.db as unknown as { risutaniumCharMeta?: unknown, characters: { chaId: string }[] }

const memoOf = (): string | undefined => {
    const read = readCharMeta(host.risutaniumCharMeta)
    return read.kind === 'readable' ? read.value.entries.find((entry) => entry.chaId === 'A')?.memo : undefined
}

let mounted: ReturnType<typeof mount> | null = null
let target: HTMLElement
const onclose = vi.fn()
const showToast = vi.fn()

function open(props: { initial?: string, unreadable?: boolean } = {}): void {
    mounted = mount(CharacterMemoDialog, { target, props: { chaId: 'A', name: 'Ann', initial: '', onclose, ...props } })
    flushSync()
}

function closeDialog(): void {
    if (mounted) {
        unmount(mounted)
        mounted = null
    }
}

const field = (): HTMLTextAreaElement => target.querySelector('textarea')!

function type(text: string): void {
    field().value = text
    field().dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function pressBack(): boolean {
    const result = window.__risuTaniumBack?.()
    flushSync()
    return result === true
}

beforeEach(() => {
    host.risutaniumCharMeta = undefined
    host.characters = [{ chaId: 'A' }]
    requestSaveNow.mockClear()
    announceCharMetaUnreadable.mockClear()
    onclose.mockClear()
    showToast.mockClear()
    resetBackHandlersForTests()
    installBackGuard({ showToast })
    target = document.createElement('div')
    document.body.appendChild(target)
})

afterEach(() => {
    closeDialog()
    target.remove()
    document.body.replaceChildren()
    resetBackHandlersForTests()
})

describe('CharacterMemoDialog', () => {
    test('(N) U-10 T2-N8 the help line is rendered once, with the character name in the title and focus in the text', () => {
        open()
        const text = target.textContent ?? ''
        expect(text.split(language.charMemoHelp)).toHaveLength(2)
        expect(target.querySelector('h2')?.textContent).toBe(language.charMemoTitle('Ann'))
        expect(document.activeElement).toBe(field())
        expect(field().getAttribute('maxlength')).toBe(String(MEMO_MAX))
        expect(target.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true')
    })

    test('(N) the counter follows the held text', () => {
        open({ initial: 'abc' })
        expect(target.textContent).toContain(language.charMemoCounter(3, MEMO_MAX))
        type('abcdef')
        expect(target.textContent).toContain(language.charMemoCounter(6, MEMO_MAX))
    })

    test('(N) U-10 Close commits the typed text, then closes once', () => {
        open()
        type('kept by Close')
        expect(memoOf()).toBeUndefined()
        const close = Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.charMemoClose)!
        close.click()
        expect(memoOf()).toBe('kept by Close')
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('(N) U-10 Back commits the typed text and closes without the quit warning; the next Back is the quit guard', () => {
        open()
        type('kept by Back')
        expect(pressBack()).toBe(true)
        expect(memoOf()).toBe('kept by Back')
        expect(onclose).toHaveBeenCalledTimes(1)
        expect(showToast).not.toHaveBeenCalled()
        closeDialog()
        expect(pressBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('(N) Escape commits the typed text and closes', () => {
        open()
        type('kept by Escape')
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        flushSync()
        expect(memoOf()).toBe('kept by Escape')
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('(N) blur commits at once', () => {
        open()
        type('kept by blur')
        field().dispatchEvent(new FocusEvent('blur'))
        expect(memoOf()).toBe('kept by blur')
    })

    test('(N) U-10 an unmount commits what is pending and unregisters: a later leave flush and Back do nothing', () => {
        open()
        type('pending at unmount')
        closeDialog()
        expect(memoOf()).toBe('pending at unmount')
        requestSaveNow.mockClear()
        flushPageBeforeLeaving()
        expect(requestSaveNow).not.toHaveBeenCalled()
        expect(pressBack()).toBe(true)
        expect(showToast).toHaveBeenCalledTimes(1)
    })

    test('(N) a leave flush while the dialog is open commits and requests the save', () => {
        open()
        type('typed, then Home')
        flushPageBeforeLeaving()
        expect(memoOf()).toBe('typed, then Home')
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test('(N) F5 an unreadable meta shows the text read-only and announces once at open', () => {
        host.risutaniumCharMeta = { v: 9 }
        open({ unreadable: true })
        expect(announceCharMetaUnreadable).toHaveBeenCalledTimes(1)
        expect(field().readOnly).toBe(true)
        closeDialog()
        expect(host.risutaniumCharMeta).toEqual({ v: 9 })
        expect(announceCharMetaUnreadable).toHaveBeenCalledTimes(1)
    })

    test('(G) a readable meta announces nothing', () => {
        open()
        expect(announceCharMetaUnreadable).not.toHaveBeenCalled()
        expect(field().readOnly).toBe(false)
    })
})
