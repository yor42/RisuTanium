// @vitest-environment jsdom

/**
 * T-1a: the memory section of an assistant's detail. NEW (no pre-fix base): its value is the mutants it kills. M1 (local `on`
 * before the await), M8 (an inert container leaves turning on enabled), M9 (the status region only together with its text), UM3
 * (the controls ignore `disabled`), UM4 (the notes entry hidden while off), UM8 (the chats fragment for an unreadable answer)
 * and UM17 (`aria-disabled` without the click guard) turn it red.
 *
 * REAL: the controls, the host, the dialog sheet, the assistant and memory writers, the engine actions. MOCKED: `stores.svelte`.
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
import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant, setAssistantMemory } from 'src/ts/process/utility/assistants/assistantStore'
import { createNote, setLegacyChoice } from 'src/ts/process/utility/assistants/memoryStore'
import { DBState } from 'src/ts/stores.svelte'
import AssistantMemoryControls from '../memory/AssistantMemoryControls.svelte'
import MemoryDialogHost from '../memory/MemoryDialogHost.svelte'
import { resetMemoryDialogsForTests } from '../memory/memoryDialogs.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''
let B = ''
let errors: ReturnType<typeof vi.spyOn>

function mountInto(component: typeof AssistantMemoryControls | typeof MemoryDialogHost, props: Record<string, unknown>): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(component as never, { target, props }), target })
    flushSync()
    return target
}

function controls(id: string, extra: Record<string, unknown> = {}): HTMLElement {
    return mountInto(AssistantMemoryControls, { assistantId: id, onopennotes: () => {}, onopenprofile: () => {}, ...extra })
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
const sheetButton = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((candidate) => candidate.textContent?.trim() === label)
const snapshot = () => JSON.stringify(DBState.db)
const container = () => DBState.db.utilityMemory as unknown as Record<string, unknown> | undefined

async function settle(): Promise<void> {
    await Promise.resolve()
    await Promise.resolve()
    flushSync()
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'B' }) as { id: string }).id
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
    DBState.db = {} as unknown as Database
})

describe('the switch', () => {
    test('a new assistant shows memory off, mounting writes nothing, and the status region exists from mount (M9)', () => {
        const before = snapshot()
        const root = controls(A)

        expect(byId(root, 'manager-memory-switch')?.getAttribute('aria-checked')).toBe('false')
        expect(byId(root, 'manager-memory-switch')?.getAttribute('role')).toBe('switch')
        const region = byId(root, 'manager-memory-notice')
        expect(region?.getAttribute('role')).toBe('status')
        expect(region?.getAttribute('aria-live')).toBe('polite')
        expect(region?.textContent).toBe('')
        expect(snapshot()).toBe(before)
    })

    test('M1: while the question is open the switch stays off; Include stores the answer and turns it on', async () => {
        const root = controls(A)
        mountInto(MemoryDialogHost, { background: [] })
        const press = byId(root, 'manager-memory-switch') as HTMLButtonElement

        press.click()
        flushSync()
        expect(dialog()).not.toBeNull()
        expect(press.getAttribute('aria-checked')).toBe('false')
        expect(press.getAttribute('aria-busy')).toBe('true')
        expect(findAssistant(A)?.memory).toBe(false)
        expect(container()).toBeUndefined()

        sheetButton(text.legacyInclude)?.click()
        await settle()
        expect(press.getAttribute('aria-checked')).toBe('true')
        expect(press.getAttribute('aria-busy')).toBe('false')
        expect(findAssistant(A)?.memory).toBe(true)
        expect((container()?.legacyChats as { choice: string }).choice).toBe('include')
        expect(byId(root, 'manager-memory-summary')?.textContent).toContain(text.summaryOn)
        expect(byId(root, 'manager-memory-summary')?.textContent).toContain(text.summaryChatsIn)
    })

    test('Cancel stores nothing and leaves memory off; the next press asks again', async () => {
        const root = controls(A)
        mountInto(MemoryDialogHost, { background: [] })
        const press = byId(root, 'manager-memory-switch') as HTMLButtonElement
        const before = snapshot()

        press.click()
        flushSync()
        sheetButton(language.cancel)?.click()
        await settle()
        expect(snapshot()).toBe(before)
        expect(press.getAttribute('aria-checked')).toBe('false')
        expect(byId(root, 'manager-memory-notice')?.textContent).toBe('')

        press.click()
        flushSync()
        expect(dialog()).not.toBeNull()
    })

    test('a second assistant turns on without asking, and turning off never asks and keeps the answer and the notes', async () => {
        const first = controls(A)
        const second = controls(B)
        mountInto(MemoryDialogHost, { background: [] })
        byId(first, 'manager-memory-switch')?.click()
        flushSync()
        sheetButton(text.legacyExclude)?.click()
        await settle()
        expect(findAssistant(A)?.memory).toBe(true)
        expect(createNote(A, 'keep me').ok).toBe(true)

        byId(second, 'manager-memory-switch')?.click()
        await settle()
        expect(dialog()).toBeNull()
        expect(findAssistant(B)?.memory).toBe(true)

        byId(first, 'manager-memory-switch')?.click()
        await settle()
        expect(dialog()).toBeNull()
        expect(findAssistant(A)?.memory).toBe(false)
        expect((container()?.legacyChats as { choice: string }).choice).toBe('exclude')
        expect((container()?.notes as unknown[]).length).toBe(1)
        expect(byId(first, 'manager-memory-summary')?.textContent).toContain(text.summaryNotes(1))
        expect(byId(first, 'manager-memory-summary')?.textContent).toContain(text.summaryChatsOut)
    })

    test('with no host mounted a press leaves memory off, stores no answer and shows refusal.failed', async () => {
        const root = controls(A)
        byId(root, 'manager-memory-switch')?.click()
        await settle()

        expect(findAssistant(A)?.memory).toBe(false)
        expect(container()).toBeUndefined()
        expect(byId(root, 'manager-memory-notice')?.textContent).toBe(text.refusal.failed)
    })
})

describe('the standing states and the click guard', () => {
    function expectNoEffect(root: HTMLElement): void {
        const before = snapshot()
        byId(root, 'manager-memory-switch')?.click()
        flushSync()
        expect(dialog()).toBeNull()
        expect(snapshot()).toBe(before)
    }

    test('M8/UM17: an inert container disables turning on (attribute and click), keeps the link, hides the notes entry', () => {
        DBState.db.utilityMemory = { v: 2, notes: [] } as never
        mountInto(MemoryDialogHost, { background: [] })
        const root = controls(A)

        expect(byId(root, 'manager-memory-switch')?.getAttribute('aria-disabled')).toBe('true')
        expectNoEffect(root)
        expect(byId(root, 'manager-memory-standing')?.textContent).toBe(text.newerContainer)
        expect(byId(root, 'manager-memory-notes-entry')).toBeNull()
        expect(byId(root, 'manager-memory-profile-link')).not.toBeNull()
        const describedBy = byId(root, 'manager-memory-switch')?.getAttribute('aria-describedby') ?? ''
        expect(describedBy.split(' ').some((id) => document.getElementById(id)?.textContent === text.newerContainer)).toBe(true)
    })

    test('an inert container still lets the switch turn memory off', () => {
        expect(setAssistantMemory(A, true).ok).toBe(true)
        DBState.db.utilityMemory = { v: 2 } as never
        const root = controls(A)

        expect(byId(root, 'manager-memory-switch')?.getAttribute('aria-disabled')).toBe('false')
        byId(root, 'manager-memory-switch')?.click()
        flushSync()
        expect(findAssistant(A)?.memory).toBe(false)
    })

    test('UM8: an unreadable answer disables turning on, omits the chats fragment, shows the standing text and keeps the notes entry', () => {
        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 2 } } as never
        mountInto(MemoryDialogHost, { background: [] })
        const root = controls(A)

        expect(byId(root, 'manager-memory-switch')?.getAttribute('aria-disabled')).toBe('true')
        expectNoEffect(root)
        const summary = byId(root, 'manager-memory-summary')?.textContent ?? ''
        expect(summary).not.toContain(text.summaryChatsIn)
        expect(summary).not.toContain(text.summaryChatsOut)
        expect(byId(root, 'manager-memory-standing')?.textContent).toBe(text.newerLegacyChoice)
        expect(byId(root, 'manager-memory-notes-entry')).not.toBeNull()
    })

    test('UM4: the notes entry is present while memory is off, and it and the link fire their callbacks', () => {
        const opened: string[] = []
        const root = controls(A, { onopennotes: () => opened.push('notes'), onopenprofile: () => opened.push('profile') })

        byId(root, 'manager-memory-notes-entry')?.click()
        byId(root, 'manager-memory-profile-link')?.click()
        expect(opened).toEqual(['notes', 'profile'])
    })

    test('UM3/UM17: while disabled the switch is aria-disabled, a click does nothing, and the entries are disabled', () => {
        mountInto(MemoryDialogHost, { background: [] })
        const root = controls(A, { disabled: true })

        expect(byId(root, 'manager-memory-switch')?.getAttribute('aria-disabled')).toBe('true')
        expectNoEffect(root)
        expect((byId(root, 'manager-memory-notes-entry') as HTMLButtonElement).disabled).toBe(true)
        expect((byId(root, 'manager-memory-profile-link') as HTMLButtonElement).disabled).toBe(true)
    })

    test('a readable answer shows its fragment; no answer omits it', () => {
        const none = controls(A)
        expect(byId(none, 'manager-memory-summary')?.textContent).not.toContain(text.summaryChatsIn)
        expect(setLegacyChoice('include').ok).toBe(true)
        const some = controls(B)
        expect(byId(some, 'manager-memory-summary')?.textContent).toContain(text.summaryChatsIn)
    })

    test('the notes entry takes focus once when Back returned from the notes view', () => {
        let done = 0
        const root = controls(A, { focusNotesEntry: true, onfocusdone: () => { done++ } })

        expect(document.activeElement).toBe(byId(root, 'manager-memory-notes-entry'))
        expect(done).toBe(1)
    })
})
