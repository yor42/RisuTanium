// @vitest-environment jsdom

/**
 * T-3b: the profile-wide memory section. NEW (no pre-fix base): its value is the mutants it kills. M40 (Left out opens a dialog
 * or Included writes without one), M41 (33 is clamped to 32 and written), M42 (the field of an unreadable count stays enabled),
 * M43 (a local answer value), M58 (invalid input without the imperative field reset), UM6 (`onfocusdone` not called) and UM15
 * (a refused valid commit leaves the typed value in the field) turn it red.
 *
 * REAL: the section, the host, the dialog sheet, the memory writers, the engine actions. MOCKED: `stores.svelte`.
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
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { MAX_CONTAINER_BYTES, containerBytes } from 'src/ts/process/utility/assistants/memoryModel'
import { setCasualMemory, setLegacyChoice } from 'src/ts/process/utility/assistants/memoryStore'
import { DBState } from 'src/ts/stores.svelte'
import MemoryDialogHost from '../memory/MemoryDialogHost.svelte'
import ProfileMemorySettings from '../memory/ProfileMemorySettings.svelte'
import { resetMemoryDialogsForTests } from '../memory/memoryDialogs.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let errors: ReturnType<typeof vi.spyOn>

function mountInto(component: typeof ProfileMemorySettings | typeof MemoryDialogHost, props: Record<string, unknown>): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(component as never, { target, props }), target })
    flushSync()
    return target
}

const settings = (props: Record<string, unknown> = {}) => mountInto(ProfileMemorySettings, props)
const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
const sheetButton = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((candidate) => candidate.textContent?.trim() === label)
const container = () => DBState.db.utilityMemory as unknown as Record<string, unknown> | undefined
const snapshot = () => JSON.stringify(DBState.db)

function type(root: HTMLElement, value: string): HTMLInputElement {
    const field = byId(root, 'manager-memory-recall') as HTMLInputElement
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    return field
}

async function settle(): Promise<void> {
    await Promise.resolve()
    await Promise.resolve()
    flushSync()
}

/** A usable container whose canonical size is just under the cap, so one more key does not fit. */
function fullContainer(): Record<string, unknown> {
    const note = (index: number, body: string) => ({ v: 1, id: `n${index}`, assistantId: 'x', audience: 'private', author: { kind: 'user' }, text: body, createdAt: 1, updatedAt: 1 })
    let pad = 1000
    for (let round = 0; round < 8; round++) {
        const built = { v: 1, notes: [note(0, 'a'.repeat(pad))] }
        const slack = MAX_CONTAINER_BYTES - 6 - containerBytes(built)
        if (slack === 0) return built
        pad += slack
    }
    throw new Error('could not size the container')
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    DBState.db = {} as unknown as Database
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

describe('the recall count', () => {
    test('the default shows 8 with the default marker, writes nothing on mount, and Use default is disabled', () => {
        const root = settings()

        expect((byId(root, 'manager-memory-recall') as HTMLInputElement).value).toBe('8')
        expect(byId(root, 'manager-memory-recall-default')?.textContent).toBe(text.recallDefault)
        expect((byId(root, 'manager-memory-recall-reset') as HTMLButtonElement).disabled).toBe(true)
        expect(container()).toBeUndefined()
        expect(root.textContent).toContain(text.recallHelp(1, 32, 8))
    })

    test('set 20 stores it; Use default removes the key', () => {
        const root = settings()
        type(root, '20')

        expect(container()?.recallCount).toBe(20)
        expect(byId(root, 'manager-memory-recall-default')).toBeNull()
        click(byId(root, 'manager-memory-recall-reset'))
        expect('recallCount' in (container() ?? {})).toBe(false)
        expect((byId(root, 'manager-memory-recall') as HTMLInputElement).value).toBe('8')
    })

    test('M41/M58: from a stored 20, empty, text, 2.5, 0 and 33 each leave 20, show recallInvalid and keep "20" in the field', () => {
        DBState.db.utilityMemory = { v: 1, recallCount: 20 } as never
        const root = settings()

        for (const bad of ['', 'abc', '2.5', '0', '33']) {
            const field = type(root, bad)
            expect(container()?.recallCount, bad).toBe(20)
            expect(field.value, bad).toBe('20')
            expect(byId(root, 'manager-memory-profile-notice')?.textContent, bad).toBe(text.recallInvalid(1, 32))
        }
    })

    test('UM15: at the byte cap with the key absent, 16 shows refusal.fullSize, writes nothing and the field shows 8', () => {
        DBState.db.utilityMemory = fullContainer() as never
        const before = snapshot()
        const root = settings()

        const field = type(root, '16')
        expect(snapshot()).toBe(before)
        expect(byId(root, 'manager-memory-profile-notice')?.textContent).toBe(text.refusal.fullSize(MAX_CONTAINER_BYTES / 1024))
        expect(field.value).toBe('8')
    })

    test('M42: an unreadable stored count shows 8 and the explanation, with the field and Use default disabled, and is never rewritten', () => {
        DBState.db.utilityMemory = { v: 1, recallCount: 40 } as never
        const root = settings()

        expect((byId(root, 'manager-memory-recall') as HTMLInputElement).value).toBe('8')
        expect((byId(root, 'manager-memory-recall') as HTMLInputElement).disabled).toBe(true)
        expect((byId(root, 'manager-memory-recall-reset') as HTMLButtonElement).disabled).toBe(true)
        expect(byId(root, 'manager-memory-recall-newer')?.textContent).toBe(text.recallNewer(8))
        expect(container()?.recallCount).toBe(40)
    })

    test('an inert container disables both controls and shows newerContainer', () => {
        DBState.db.utilityMemory = { v: 2, legacyChats: { v: 1, choice: 'include', at: 1 } } as never
        const root = settings()

        expect((byId(root, 'manager-memory-recall') as HTMLInputElement).disabled).toBe(true)
        expect((byId(root, 'manager-memory-recall-reset') as HTMLButtonElement).disabled).toBe(true)
        expect(byId(root, 'manager-memory-profile-standing')?.textContent).toBe(text.newerContainer)
        expect(byId(root, 'manager-memory-legacy-include')).toBeNull()
        expect(byId(root, 'manager-memory-legacy-exclude')).toBeNull()
    })
})

function click(element: HTMLElement | null | undefined): void {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

describe('the older-chats answer', () => {
    test('absent answer: the not-asked line and no buttons; unreadable answer: the newer line and no buttons', () => {
        const absent = settings()
        expect(byId(absent, 'manager-memory-legacy-unasked')?.textContent).toBe(text.legacyNotAsked)
        expect(byId(absent, 'manager-memory-legacy-include')).toBeNull()

        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 2 } } as never
        const unreadable = settings()
        expect(byId(unreadable, 'manager-memory-legacy-newer')?.textContent).toBe(text.newerLegacyChoice)
        expect(byId(unreadable, 'manager-memory-legacy-exclude')).toBeNull()
    })

    test('M40/M43: Left out writes at once; Included asks first, and the pressed state follows the stored answer only', async () => {
        expect(setLegacyChoice('include').ok).toBe(true)
        mountInto(MemoryDialogHost, { background: [] })
        const root = settings()
        const included = byId(root, 'manager-memory-legacy-include') as HTMLButtonElement
        const left = byId(root, 'manager-memory-legacy-exclude') as HTMLButtonElement
        expect(root.querySelector('[role="group"]')).not.toBeNull()
        expect(included.getAttribute('aria-pressed')).toBe('true')

        left.click()
        await settle()
        expect(dialog()).toBeNull()
        expect((container()?.legacyChats as { choice: string }).choice).toBe('exclude')
        expect(left.getAttribute('aria-pressed')).toBe('true')
        expect(included.getAttribute('aria-pressed')).toBe('false')

        included.click()
        flushSync()
        expect(dialog()).not.toBeNull()
        expect(dialog()?.textContent).toContain(text.includeTitle)
        expect(left.getAttribute('aria-pressed')).toBe('true')
        expect(included.getAttribute('aria-pressed')).toBe('false')

        sheetButton(language.cancel)?.click()
        await settle()
        expect(left.getAttribute('aria-pressed')).toBe('true')
        expect(included.getAttribute('aria-pressed')).toBe('false')
        expect((container()?.legacyChats as { choice: string }).choice).toBe('exclude')

        included.click()
        flushSync()
        sheetButton(text.legacyInclude)?.click()
        await settle()
        expect((container()?.legacyChats as { choice: string }).choice).toBe('include')
        expect(included.getAttribute('aria-pressed')).toBe('true')
    })

    test('pressing the answer already stored opens no dialog and writes nothing', async () => {
        expect(setLegacyChoice('exclude').ok).toBe(true)
        mountInto(MemoryDialogHost, { background: [] })
        const root = settings()
        const before = snapshot()

        byId(root, 'manager-memory-legacy-exclude')?.click()
        await settle()
        expect(dialog()).toBeNull()
        expect(snapshot()).toBe(before)
    })

    test('with no host, Included shows refusal.failed and the stored answer is unchanged', async () => {
        expect(setLegacyChoice('exclude').ok).toBe(true)
        const root = settings()

        byId(root, 'manager-memory-legacy-include')?.click()
        await settle()
        expect((container()?.legacyChats as { choice: string }).choice).toBe('exclude')
        expect(byId(root, 'manager-memory-profile-notice')?.textContent).toBe(text.refusal.failed)
    })
})

describe('the focus request', () => {
    test('UM6: it scrolls to and focuses the section and calls onfocusdone once', () => {
        const scroll = vi.fn()
        Element.prototype.scrollIntoView = scroll
        let done = 0
        const root = settings({ focusRequest: true, onfocusdone: () => { done++ } })

        expect(document.activeElement).toBe(byId(root, 'manager-memory-profile'))
        expect(scroll).toHaveBeenCalledWith({ block: 'start' })
        expect(done).toBe(1)
    })

    test('without a request the section is not focused', () => {
        const root = settings({ focusRequest: false })
        expect(document.activeElement).not.toBe(byId(root, 'manager-memory-profile'))
    })
})

describe('the memory of chats without an assistant (T25)', () => {
    const casualOn = () => (container()?.casualChats as { on: boolean } | undefined)?.on

    test('the switch shows off by default, the help names Quick Chat, and nothing is written on mount', () => {
        const root = settings()

        expect(byId(root, 'manager-memory-casual-off')?.getAttribute('aria-pressed')).toBe('true')
        expect(byId(root, 'manager-memory-casual-on')?.getAttribute('aria-pressed')).toBe('false')
        expect(byId(root, 'manager-memory-casual-help')?.textContent).toBe(text.casualHelp)
        expect(text.casualHelp).toContain('Quick Chat')
        expect(container()).toBeUndefined()
    })

    test('On asks the older-chats question first; a dismissal writes nothing and shows no notice', async () => {
        mountInto(MemoryDialogHost, { background: [] })
        const root = settings()
        const before = snapshot()

        byId(root, 'manager-memory-casual-on')?.click()
        await settle()
        expect(dialog()).not.toBeNull()
        sheetButton(language.cancel)?.click()
        await settle()

        expect(snapshot()).toBe(before)
        expect(byId(root, 'manager-memory-profile-notice')?.textContent).toBe('')
        expect(byId(root, 'manager-memory-casual-off')?.getAttribute('aria-pressed')).toBe('true')
    })

    test('an answer stores the choice and switches on; with Left out the status line shows, with Included it does not', async () => {
        mountInto(MemoryDialogHost, { background: [] })
        const root = settings()

        byId(root, 'manager-memory-casual-on')?.click()
        await settle()
        sheetButton(text.legacyExclude)?.click()
        await settle()

        expect(casualOn()).toBe(true)
        expect(byId(root, 'manager-memory-casual-on')?.getAttribute('aria-pressed')).toBe('true')
        expect(byId(root, 'manager-memory-casual-legacy')?.textContent).toBe(text.casualLegacyExcluded)

        byId(root, 'manager-memory-legacy-include')?.click()
        await settle()
        sheetButton(text.legacyInclude)?.click()
        await settle()
        expect(byId(root, 'manager-memory-casual-legacy')).toBeNull()
    })

    test('Off never asks and keeps the answer', async () => {
        expect(setLegacyChoice('include').ok).toBe(true)
        expect(setCasualMemory(true).ok).toBe(true)
        const root = settings()

        byId(root, 'manager-memory-casual-off')?.click()
        await settle()

        expect(dialog()).toBeNull()
        expect(casualOn()).toBe(false)
        expect((container()?.legacyChats as { choice: string }).choice).toBe('include')
    })

    test('an unreadable switch shows casualNewer, locks both buttons and keeps the value', async () => {
        DBState.db.utilityMemory = { v: 1, casualChats: { v: 2, on: true, at: 1 } } as never
        const root = settings()
        const before = snapshot()

        expect(byId(root, 'manager-memory-casual-newer')?.textContent).toBe(text.casualNewer)
        expect((byId(root, 'manager-memory-casual-on') as HTMLButtonElement).disabled).toBe(true)
        expect((byId(root, 'manager-memory-casual-off') as HTMLButtonElement).disabled).toBe(true)
        expect(byId(root, 'manager-memory-casual-off')?.getAttribute('aria-pressed')).toBe('true')
        byId(root, 'manager-memory-casual-on')?.click()
        await settle()
        expect(snapshot()).toBe(before)
    })

    test('a casual switch that turns unreadable between the click and the answer is refused with casualNewer and kept', async () => {
        mountInto(MemoryDialogHost, { background: [] })
        const root = settings()

        byId(root, 'manager-memory-casual-on')?.click()
        await settle()
        DBState.db.utilityMemory = { v: 1, casualChats: { v: 2, on: true, at: 1 } } as never
        sheetButton(text.legacyInclude)?.click()
        await settle()

        expect(byId(root, 'manager-memory-profile-notice')?.textContent).toBe(text.casualNewer)
        expect(container()).toEqual({ v: 1, casualChats: { v: 2, on: true, at: 1 } })
    })

    test('the list of left-out chat messages is part of the section', () => {
        DBState.db.utilityMemory = { v: 1, chatLeftOut: [{ v: 1, conversationId: 'gone', rawHash: 'h', at: 1 }] } as never
        const root = settings()

        expect(byId(root, 'manager-memory-casual-excluded-row')?.textContent).toContain(text.excludedRowGone)
    })
})
