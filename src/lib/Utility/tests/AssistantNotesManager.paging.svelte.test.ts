// @vitest-environment jsdom

/**
 * T-2b: paging, search, the filter and the code-point counter of the notes manager. NEW (no pre-fix base): its value is the
 * mutants it kills. M23 (the page size is unbounded), M24 (the counter uses `.length`), M25 (search is case-sensitive) and M51
 * (a change to the search or the filter keeps the expanded page count) turn it red.
 *
 * REAL: the manager, the editor, the memory writers. MOCKED: `stores.svelte`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { createAssistantNav } from 'src/ts/manager/assistantNav.svelte'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { MAX_NOTE_CODE_POINTS } from 'src/ts/process/utility/assistants/memoryModel'
import { createNote, setNoteDisabled } from 'src/ts/process/utility/assistants/memoryStore'
import { DBState } from 'src/ts/stores.svelte'
import AssistantNotesManager from '../memory/AssistantNotesManager.svelte'
import { resetMemoryDialogsForTests } from '../memory/memoryDialogs.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const allById = (root: ParentNode, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const rowTexts = (root: ParentNode) => allById(root, 'manager-memory-note-text').map((element) => element.textContent)
const container = () => DBState.db.utilityMemory as unknown as { notes?: Array<Record<string, unknown>> } | undefined
const click = (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

function mountManager(): { root: HTMLElement, nav: ReturnType<typeof createAssistantNav> } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const nav = createAssistantNav()
    nav.openNotes(A)
    mounted.push({ instance: mount(AssistantNotesManager, { target, props: { nav, assistantId: A, assistantLabel: 'Alpha' } }), target })
    flushSync()
    return { root: target, nav }
}

function search(root: ParentNode, value: string): void {
    const field = byId(root, 'manager-memory-search') as HTMLInputElement
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function choose(root: ParentNode, value: string): void {
    const select = byId(root, 'manager-memory-filter') as HTMLSelectElement
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

function type(root: ParentNode, value: string): void {
    const field = root.querySelector('textarea')!
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function seedMany(count: number): void {
    for (let index = 1; index <= count; index++) {
        expect(createNote(A, `Note ${String(index).padStart(3, '0')}`).ok).toBe(true)
    }
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'Alpha' }) as { id: string }).id
})
afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    document.body.innerHTML = ''
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    DBState.db = {} as unknown as Database
})

describe('paging', () => {
    test('M23: 120 notes show 50 rows, Show more adds 50 and then the rest, and the button goes with the last page', () => {
        seedMany(120)
        const { root } = mountManager()

        expect(allById(root, 'manager-memory-note')).toHaveLength(50)
        expect(rowTexts(root)[0]).toBe('Note 120')
        expect(byId(root, 'manager-memory-show-more')?.textContent).toBe(language.utility.history.showMore(70))

        click(byId(root, 'manager-memory-show-more'))
        expect(allById(root, 'manager-memory-note')).toHaveLength(100)
        expect(byId(root, 'manager-memory-show-more')?.textContent).toBe(language.utility.history.showMore(20))

        click(byId(root, 'manager-memory-show-more'))
        expect(allById(root, 'manager-memory-note')).toHaveLength(120)
        expect(byId(root, 'manager-memory-show-more')).toBeNull()
    })

    test('Show more moves focus to the first new row', async () => {
        seedMany(60)
        const { root } = mountManager()

        click(byId(root, 'manager-memory-show-more'))
        await vi.waitFor(() => expect(document.activeElement).toBe(allById(root, 'manager-memory-note-edit')[50]))
    })

    test('M51: after Show more, a change to the search shows 50 rows again', () => {
        seedMany(120)
        const { root } = mountManager()
        click(byId(root, 'manager-memory-show-more'))
        expect(allById(root, 'manager-memory-note')).toHaveLength(100)

        search(root, 'note')
        expect(allById(root, 'manager-memory-note')).toHaveLength(50)
        expect(byId(root, 'manager-memory-show-more')?.textContent).toBe(language.utility.history.showMore(70))
    })

    test('M51: after Show more, a change to the filter shows 50 rows again', () => {
        seedMany(120)
        const { root } = mountManager()
        click(byId(root, 'manager-memory-show-more'))
        expect(allById(root, 'manager-memory-note')).toHaveLength(100)

        choose(root, 'active')
        expect(allById(root, 'manager-memory-note')).toHaveLength(50)
    })
})

describe('search and filter', () => {
    test('M25: search ignores case and matches inside the text', () => {
        createNote(A, 'Apple pie recipe')
        createNote(A, 'banana bread')
        const { root } = mountManager()

        search(root, 'APPLE')
        expect(rowTexts(root)).toEqual(['Apple pie recipe'])
        search(root, 'bREAD')
        expect(rowTexts(root)).toEqual(['banana bread'])
    })

    test('no match says so and shows no list; clearing the search brings the notes back', () => {
        createNote(A, 'Apple pie recipe')
        const { root } = mountManager()

        search(root, 'zebra')
        expect(byId(root, 'manager-memory-notes-nomatch')?.textContent).toBe(text.notesNoMatch)
        expect(byId(root, 'manager-memory-note-list')).toBeNull()
        search(root, '')
        expect(rowTexts(root)).toEqual(['Apple pie recipe'])
    })

    test('the filter offers All, Active and Turned off only (no author option) and splits the notes by the flag', () => {
        const on = createNote(A, 'active note')
        const off = createNote(A, 'turned off note')
        expect(on.ok && off.ok).toBe(true)
        setNoteDisabled(A, (off as { id: string }).id, true)
        const { root } = mountManager()

        const select = byId(root, 'manager-memory-filter') as HTMLSelectElement
        expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
            ['all', text.filterAll], ['active', text.filterActive], ['off', text.filterOff],
        ])
        expect(rowTexts(root)).toEqual(['turned off note', 'active note'])
        choose(root, 'active')
        expect(rowTexts(root)).toEqual(['active note'])
        choose(root, 'off')
        expect(rowTexts(root)).toEqual(['turned off note'])
    })
})

describe('the counter', () => {
    test('it appears from 1,800 code points', () => {
        const { root } = mountManager()
        click(byId(root, 'manager-memory-add'))

        type(root, 'x'.repeat(1799))
        expect(byId(root, 'manager-memory-note-count')).toBeNull()
        type(root, 'x'.repeat(1800))
        expect(byId(root, 'manager-memory-note-count')?.textContent).toBe(text.noteLength(1800, MAX_NOTE_CODE_POINTS))
    })

    test('M24: 2,000 emoji are allowed and 2,001 are blocked, counting code points rather than UTF-16 units', () => {
        const { root, nav } = mountManager()
        click(byId(root, 'manager-memory-add'))

        type(root, '😀'.repeat(MAX_NOTE_CODE_POINTS))
        expect(byId(root, 'manager-memory-note-count')?.textContent).toBe(text.noteLength(2000, 2000))
        expect(byId(root, 'manager-memory-note-save')?.getAttribute('aria-disabled')).toBe('false')
        expect(byId(root, 'manager-memory-note-over')).toBeNull()

        type(root, '😀'.repeat(MAX_NOTE_CODE_POINTS + 1))
        expect(byId(root, 'manager-memory-note-count')?.textContent).toBe(text.noteLength(2001, 2000))
        expect(byId(root, 'manager-memory-note-save')?.getAttribute('aria-disabled')).toBe('true')
        expect(byId(root, 'manager-memory-note-over')?.textContent).toBe(text.noteTooLong(MAX_NOTE_CODE_POINTS))
        const field = root.querySelector('textarea')!
        expect(field.getAttribute('aria-describedby')).toContain(byId(root, 'manager-memory-note-over')!.id)

        // The click guard: aria-disabled does not stop a click, so Save returns before it writes.
        click(byId(root, 'manager-memory-note-save'))
        expect(container()?.notes ?? []).toHaveLength(0)
        expect(nav.editing).toBe('new')

        type(root, '😀'.repeat(MAX_NOTE_CODE_POINTS))
        click(byId(root, 'manager-memory-note-save'))
        expect(container()?.notes).toHaveLength(1)
    })

    test('an empty note cannot be saved', () => {
        const { root } = mountManager()
        click(byId(root, 'manager-memory-add'))
        type(root, '   ')

        click(byId(root, 'manager-memory-note-save'))
        expect(container()?.notes ?? []).toHaveLength(0)
    })
})
