// @vitest-environment jsdom

/**
 * The dialogs of the upkeep of the sync folder, through the real `SyncHost` over `hostState`: the clean-up list, the password
 * change, the forget confirm, the rename form and the message that offers to forget the folder. Guards: nothing here exists
 * without the components; each rule is falsified by the scratch mutant named beside it.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../../ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../ts/stores.svelte'))

import { language } from '../../lang'
import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { dispatchBack, resetBackHandlersForTests } from '../../ts/backHandlers'
import type { CleanItem } from '../../ts/drive/sync/syncNative'
import { hostState, openScreen, resetHostStateForTests, type ScreenAnswer, type ScreenBody } from '../../ts/syncFolder/hostState.svelte'
import { cleanHeldLine, cleanItemLine, forgetPrompt, type Formats } from '../../ts/syncFolder/texts'
import SyncHost from './SyncHost.svelte'

const ARM_MS = 250
const texts = language.syncFolder
const formats: Formats = { time: ms => `<${ms}>`, size: bytes => `${bytes} B` }
const mounted: Array<ReturnType<typeof mount>> = []

beforeEach(() => {
    vi.useFakeTimers()
    resetBackHandlersForTests()
})

afterEach(async () => {
    for (const app of mounted.splice(0)) await unmount(app)
    document.body.replaceChildren()
    resetHostStateForTests()
    resetBackHandlersForTests()
    vi.useRealTimers()
})

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tickFake()
        await Promise.resolve()
    }
    flushSync()
}

async function show(screen: ScreenBody, draft: { selected?: boolean[], name?: string } = {}): Promise<{ answer: Promise<ScreenAnswer> }> {
    mounted.push(mount(SyncHost, { target: document.body, props: {} }))
    const answer = openScreen(screen, draft)
    await settle()
    return { answer }
}

const byPart = <T extends HTMLElement = HTMLElement>(part: string) => document.querySelector<T>(`[data-part="${part}"]`)
const focused = () => document.activeElement as HTMLElement
const ticks = () => [...document.querySelectorAll<HTMLInputElement>('[data-part="sync-folder-item"]')]
const confirmButton = () => byPart<HTMLButtonElement>('sync-folder-confirm')!
const lines = () => [...byPart('sync-folder-lines')!.querySelectorAll('p')].map(line => line.textContent)
const labelText = (input: HTMLInputElement) => input.closest('label')!.textContent?.trim()

function pressKey(key: string): void {
    focused().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

async function type(part: string, value: string): Promise<void> {
    const field = byPart<HTMLInputElement>(part)!
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
}

const item = (kind: CleanItem['kind'], name: string, why: CleanItem['why'] = null): CleanItem =>
    ({ kind, name, size: 4, bytes: 8, firstSeen: 1, why })
const ITEMS: readonly CleanItem[] = [item('pack', 'one.rtp'), item('root', 'two.rtr', 'body'), item('root', 'three.rtr', 'bytes')]
const HELD = [{ name: 'kept.rtr', size: 7 }]

const clean = (line: string | null = null): ScreenBody => ({ kind: 'clean', items: ITEMS, held: HELD, line, formats })
const SELECTED = { selected: [true, false, true] }

describe('the clean-up list', () => {
    test('items have labelled boxes, held files none, and Cancel has the first focus', async () => {
        await show(clean('Nothing can be deleted right now.'), SELECTED)
        expect(ticks().map(labelText)).toEqual(ITEMS.map(held => cleanItemLine(held, formats)))
        expect(ticks().map(box => box.checked)).toEqual([true, false, true])
        expect(byPart('sync-folder-files')!.getAttribute('aria-label')).toBe(texts.clean.itemsLabel)
        const kept = document.querySelector(`[aria-label="${texts.clean.heldLabel}"]`)!
        expect(kept.textContent).toContain(cleanHeldLine(HELD[0], formats))
        expect(kept.querySelector('input')).toBeNull()
        expect(document.body.textContent).toContain('Nothing can be deleted right now.')
        expect(focused().textContent?.trim()).toBe(language.cancel)
        const dialog = byPart('pattern-dialog')!
        expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe(texts.clean.title)
        expect(document.getElementById(dialog.getAttribute('aria-describedby')!)).toBe(byPart('sync-folder-lines'))
    })

    test('the confirm lines follow the ticks, and nothing ticked cannot be confirmed', async () => {
        const { answer } = await show(clean(), SELECTED)
        expect(lines()).toContain(texts.clean.willDelete(1, '8 B'))
        expect(lines()).toContain(texts.clean.willMove(1, '8 B'))
        expect(lines()).toContain(texts.clean.otherVersion(1))
        ticks()[0].click()
        await settle()
        expect(lines()).not.toContain(texts.clean.willDelete(1, '8 B'))
        ticks()[2].click()
        await settle()
        expect(confirmButton().disabled).toBe(true)
        confirmButton().click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        ticks()[1].click()
        await settle()
        confirmButton().click()
        const got = await answer
        expect(got.kind).toBe('clean')
        if (got.kind === 'clean') {
            expect(got.items).toHaveLength(1)
            expect(got.items[0]).toBe(ITEMS[1])
        }
    })

    test('a held Enter does not press the confirm', async () => {
        await show(clean(), SELECTED)
        const press = (repeat: boolean): boolean =>
            confirmButton().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }))
        expect(press(true)).toBe(false)
        expect(press(false)).toBe(true)
    })

    test.each([['Escape', () => pressKey('Escape')], ['Back', () => { expect(dispatchBack()).toBe(true) }]] as const)('%s is Cancel', async (_name, leave) => {
        const { answer } = await show(clean(), SELECTED)
        leave()
        expect(await answer).toEqual({ kind: 'cancel' })
    })

    test('the ticks survive the screen stepping aside', async () => {
        await show(clean(), SELECTED)
        ticks()[0].click()
        await settle()
        await unmount(mounted.pop()!)
        document.body.replaceChildren()
        mounted.push(mount(SyncHost, { target: document.body, props: {} }))
        await settle()
        expect(ticks().map(box => box.checked)).toEqual([false, false, true])
    })
})

describe('the password change', () => {
    const change = (problem: string | null = null): ScreenBody => ({ kind: 'change-password', problem })
    const fields = ['sync-folder-password-current', 'sync-folder-password', 'sync-folder-password-again']

    test('three labelled, hidden fields, the current one focused, with the sentence of the set-up and why it came back', async () => {
        await show(change('Wrong password.'))
        expect(fields.map(part => byPart<HTMLInputElement>(part)!.type)).toEqual(['password', 'password', 'password'])
        expect(fields.map(part => labelText(byPart<HTMLInputElement>(part)!))).toEqual(
            [texts.password.currentLabel, texts.password.newLabel, texts.password.newAgainLabel])
        expect(focused()).toBe(byPart(fields[0]))
        const dialog = byPart('pattern-dialog')!
        const described = document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent
        expect(described).toContain('Wrong password.')
        expect(described).toContain(texts.setup.forgetPassword)
    })

    test('two new entries that differ keep the form open; equal ones answer and clear the fields', async () => {
        const { answer } = await show(change())
        await type(fields[0], 'old one')
        await type(fields[1], 'new one')
        await type(fields[2], 'new two')
        byPart('sync-folder-submit')!.click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        expect(document.body.textContent).toContain(language.settingsShellDataEncryptMismatch)
        expect(focused()).toBe(byPart(fields[2]))
        await type(fields[2], 'new one')
        byPart('sync-folder-submit')!.click()
        expect(await answer).toEqual({ kind: 'change-password', current: 'old one', next: 'new one' })
        await settle()
        expect(JSON.stringify(hostState.draft)).not.toContain('old one')
    })

    test('an empty current password is refused', async () => {
        await show(change())
        await type(fields[1], 'new one')
        await type(fields[2], 'new one')
        byPart('sync-folder-submit')!.click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        expect(focused()).toBe(byPart(fields[0]))
        expect(document.body.textContent).toContain(language.rtbRestorePasswordUnusable)
    })

    test.each([['Escape', () => pressKey('Escape')], ['Back', () => { expect(dispatchBack()).toBe(true) }]] as const)('%s is Cancel', async (_name, leave) => {
        const { answer } = await show(change())
        leave()
        expect(await answer).toEqual({ kind: 'cancel' })
    })
})

describe('forget', () => {
    const forget = (): ScreenBody => ({ kind: 'forget', prompt: forgetPrompt() })
    const primary = () => byPart<HTMLButtonElement>('pattern-warn-primary')!

    test('Cancel has the first focus and the text says what stays', async () => {
        await show(forget())
        expect(focused().textContent?.trim()).toBe(language.cancel)
        expect(document.body.textContent).toContain(texts.forget.text)
        expect(primary().textContent?.trim()).toBe(texts.forget.confirm)
    })

    test('Forget ignores a press inside the arm delay, then confirms', async () => {
        const { answer } = await show(forget())
        primary().click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        await vi.advanceTimersByTimeAsync(ARM_MS + 1)
        primary().click()
        expect(await answer).toEqual({ kind: 'prompt', confirmed: true })
    })

    test.each([
        ['Cancel', () => byPart<HTMLButtonElement>('pattern-warn-cancel')!.click()],
        ['Escape', () => pressKey('Escape')],
        ['Back', () => { expect(dispatchBack()).toBe(true) }],
    ] as const)('%s keeps the folder', async (_name, leave) => {
        const { answer } = await show(forget())
        leave()
        expect(await answer).toEqual({ kind: 'prompt', confirmed: false })
    })
})

describe('the rename form', () => {
    test('the name is prefilled, with the hint and Save and no password', async () => {
        const { answer } = await show({ kind: 'setup', mode: 'rename', folderLabel: 'sync', problem: null }, { name: 'Office' })
        expect(byPart<HTMLInputElement>('sync-folder-name')!.value).toBe('Office')
        expect(document.querySelector('input[type="password"]')).toBeNull()
        expect(document.body.textContent).toContain(texts.rename.hint)
        expect(document.body.textContent).toContain(texts.tools.changeName)
        expect(byPart('sync-folder-offline')).toBeNull()
        expect(byPart('sync-folder-submit')!.textContent?.trim()).toBe(texts.rename.saveButton)
        byPart('sync-folder-submit')!.click()
        expect(await answer).toEqual({ kind: 'setup', name: 'Office', password: '' })
    })
})

describe('a message that offers to forget the folder', () => {
    const message: ScreenBody = { kind: 'message', text: texts.stop.otherFolder, action: 'forget' }

    test('its button says so and answers ok; Cancel has the first focus', async () => {
        const { answer } = await show(message)
        expect(focused().textContent?.trim()).toBe(language.cancel)
        const forget = byPart('sync-folder-choose')!
        expect(forget.textContent?.trim()).toBe(texts.tools.forgetFolder)
        forget.click()
        expect(await answer).toEqual({ kind: 'ok' })
    })

    test('Escape forgets nothing', async () => {
        const { answer } = await show(message)
        pressKey('Escape')
        expect(await answer).toEqual({ kind: 'cancel' })
    })
})
