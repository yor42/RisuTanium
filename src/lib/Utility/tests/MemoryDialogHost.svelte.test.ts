// @vitest-environment jsdom

/**
 * T-1b (DOM half): the dialog host. NEW (no pre-fix base): its value is the mutants it kills. M4 (no Back handler), M30 (the
 * include sheet shows Don't include or focuses Include first), M59 (registration at initialisation), UM2 (empty background) and
 * UM10 (the include consequences differ from `legacyFiles` + `legacyScope`) turn it red. The registry's own unions are covered
 * by memoryDialogs.test.ts.
 *
 * REAL: the host, PatternWarning/PatternDialog, the Back stack, the dialog registry. MOCKED: `stores.svelte`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, disableHighlight: writable(true), settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import MemoryDialogHost from '../memory/MemoryDialogHost.svelte'
import Harness from './MemoryDialogHostRemount.harness.svelte'
import {
    registerHost, requestConfirm, requestInclude, requestLegacyAnswer, resetMemoryDialogsForTests, type ConfirmDef,
} from '../memory/memoryDialogs.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let errors: ReturnType<typeof vi.spyOn>

function mountHost(background: readonly HTMLElement[] = []): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(MemoryDialogHost, { target, props: { background } }), target })
    flushSync()
    return target
}

const dialogs = () => Array.from(document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]'))
const buttons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button'))
const labelled = (label: string) => buttons().find((candidate) => candidate.textContent?.trim() === label)
const click = (element: HTMLElement | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    document.body.innerHTML = ''
    errors.mockRestore()
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
})

describe('the older-chats question', () => {
    test('three buttons, three consequences equal to the keys, first focus on Cancel, each button maps to its answer', async () => {
        mountHost()
        const asked = requestLegacyAnswer()
        flushSync()

        expect(dialogs()).toHaveLength(1)
        expect(buttons().map((candidate) => candidate.textContent?.trim())).toEqual([language.cancel, text.legacyExclude, text.legacyInclude])
        const body = dialogs()[0].textContent ?? ''
        expect(body).toContain(text.legacyTitle)
        for (const line of [text.legacyFiles, text.legacyNotesOnly, text.legacyScope]) expect(body).toContain(line)
        await vi.waitFor(() => expect(document.activeElement).toBe(labelled(language.cancel)))

        click(labelled(text.legacyInclude))
        expect(await asked).toBe('include')
        expect(dialogs()).toHaveLength(0)

        const second = requestLegacyAnswer()
        flushSync()
        click(labelled(text.legacyExclude))
        expect(await second).toBe('exclude')

        const third = requestLegacyAnswer()
        flushSync()
        click(labelled(language.cancel))
        expect(await third).toBe('dismiss')
    })
})

describe('the change-to-Include explanation', () => {
    test('M30/UM10: two buttons (no Don\'t include), the two consequences, first focus on Cancel, Include answers include', async () => {
        mountHost()
        const asked = requestInclude()
        flushSync()

        expect(buttons().map((candidate) => candidate.textContent?.trim())).toEqual([language.cancel, text.legacyInclude])
        const body = dialogs()[0].textContent ?? ''
        expect(body).toContain(text.includeTitle)
        expect(body).toContain(text.legacyFiles)
        expect(body).toContain(text.legacyScope)
        expect(body).not.toContain(text.legacyNotesOnly)
        await vi.waitFor(() => expect(document.activeElement).toBe(labelled(language.cancel)))

        click(labelled(text.legacyInclude))
        expect(await asked).toBe('include')

        const cancelled = requestInclude()
        flushSync()
        click(labelled(language.cancel))
        expect(await cancelled).toBe('cancel')
    })
})

describe('a confirm or danger sheet', () => {
    test('shows the definition as given, and only the primary button confirms', async () => {
        mountHost()
        const def: ConfirmDef = { severity: 'confirm', headline: 'Delete this?', consequences: ['One line.'], actions: { cancel: 'No', primary: 'Yes' } }
        const asked = requestConfirm(def)
        flushSync()

        expect(dialogs()[0].textContent).toContain('Delete this?')
        expect(dialogs()[0].textContent).toContain('One line.')
        click(labelled('Yes'))
        expect(await asked).toBe('confirm')

        const cancelled = requestConfirm(def)
        flushSync()
        click(labelled('No'))
        expect(await cancelled).toBe('cancel')
    })
})

describe('the ways out that are not a button', () => {
    test('M4: Back (dispatchBack) cancels the open sheet and handles the press', async () => {
        mountHost()
        const asked = requestLegacyAnswer()
        flushSync()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(await asked).toBe('dismiss')
        expect(dialogs()).toHaveLength(0)
    })

    test('Escape cancels the open sheet', async () => {
        mountHost()
        const asked = requestInclude()
        flushSync()

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        flushSync()
        expect(await asked).toBe('cancel')
    })

    test('with no sheet open, Back is not handled by the host', () => {
        mountHost()
        expect(dispatchBack()).toBe(false)
    })

    test('unmounting the registered host settles a pending request to its non-consent value', async () => {
        mountHost()
        const asked = requestLegacyAnswer()
        flushSync()
        const entry = mounted.pop()!
        await unmount(entry.instance as never)
        entry.target.remove()
        expect(await asked).toBe('dismiss')
    })
})

describe('registration', () => {
    test('M59: the host registers in an effect, not while it is created', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(MemoryDialogHost, { target, props: { background: [] } }), target })
        // Before the effects flush the host is not registered yet: a request finds no host.
        expect(await requestConfirm({ severity: 'confirm', headline: 'h', actions: { cancel: 'c', primary: 'p' } })).toBe('no-host')
        flushSync()
        const asked = requestInclude()
        flushSync()
        expect(dialogs()).toHaveLength(1)
        click(labelled(text.legacyInclude))
        expect(await asked).toBe('include')
    })

    test('M59: after a keyed remount the new host is the registered one: one dialog, no logged refusal, and the request is not "no-host"', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const props = $state({ generation: 0 })
        mounted.push({ instance: mount(Harness, { target, props }), target })
        flushSync()

        props.generation++
        flushSync()
        props.generation++
        flushSync()
        expect(errors).not.toHaveBeenCalled()

        const asked = requestInclude()
        flushSync()
        expect(dialogs()).toHaveLength(1)
        click(labelled(text.legacyInclude))
        expect(await asked).toBe('include')
        expect(errors).not.toHaveBeenCalled()
    })

    test('two hosts: the second is refused and logged, one dialog renders, and its unmount leaves the request pending', async () => {
        mountHost()
        mountHost()
        expect(errors).toHaveBeenCalledTimes(1)

        const asked = requestInclude()
        flushSync()
        expect(dialogs()).toHaveLength(1)

        const second = mounted.pop()!
        await unmount(second.instance as never)
        second.target.remove()
        flushSync()
        expect(dialogs()).toHaveLength(1)

        const first = mounted.pop()!
        await unmount(first.instance as never)
        first.target.remove()
        expect(await asked).toBe('cancel')
    })

    test('a host that is refused renders nothing and registers no Back handler', () => {
        const token = {}
        expect(registerHost(token)).toBe(true)
        mountHost()
        expect(dialogs()).toHaveLength(0)
        expect(dispatchBack()).toBe(false)
    })
})

describe('focus and the background', () => {
    test('UM2: the background is inert while the sheet is open and restored after; focus returns to the trigger', async () => {
        const background = document.createElement('div')
        const trigger = document.createElement('button')
        document.body.append(background, trigger)
        mountHost([background])
        trigger.focus()

        const asked = requestInclude(trigger)
        flushSync()
        expect(background.hasAttribute('inert')).toBe(true)

        click(labelled(language.cancel))
        expect(await asked).toBe('cancel')
        expect(background.hasAttribute('inert')).toBe(false)
        await vi.waitFor(() => expect(document.activeElement).toBe(trigger))
    })

    test('the sheet root is a critical part', () => {
        mountHost()
        void requestLegacyAnswer()
        flushSync()
        expect(dialogs()[0].closest('[data-part-critical]') ?? dialogs()[0].querySelector('[data-part-critical]')).not.toBeNull()
    })
})
