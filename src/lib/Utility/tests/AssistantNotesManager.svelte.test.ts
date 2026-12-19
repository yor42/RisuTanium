// @vitest-environment jsdom

/**
 * T-2a: the notes manager of one assistant. NEW (no pre-fix base): its value is the mutants it kills. M13 (another assistant's
 * notes), M14 (edit as delete plus create), M15 (Cancel on Delete all still clears), M16 (the kept line is missing), M17 (Delete
 * all also removes unreadable notes or suppressions), M18 (Add hidden while memory is off), M19 (`notesOff` not shown), M20 (the
 * cap text uses a literal 500), M22 (a refused add clears the draft), M48 and M54 (a request with no host) and UM9 (the
 * excerpt label is not bidi-escaped) turn it red.
 *
 * REAL: the manager, the editor, the host and its sheets, the memory writers and the engine actions. MOCKED: `stores.svelte`, and
 * `memoryModel` with `MAX_NOTES` set to 3, which the writers and the screen both import, so the cap text is proved to come from the bound.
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
vi.mock('src/ts/process/utility/assistants/memoryModel', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/assistants/memoryModel')>()),
    MAX_NOTES: 3,
}))
const writerFault = vi.hoisted(() => ({ on: false }))
vi.mock('src/ts/process/utility/assistants/memoryStore', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/utility/assistants/memoryStore')>()
    return {
        ...real,
        setNoteDisabled: (...args: Parameters<typeof real.setNoteDisabled>) => {
            if (writerFault.on) throw new Error('writer fault')
            return real.setNoteDisabled(...args)
        },
    }
})

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { createAssistantNav, type AssistantNav } from 'src/ts/manager/assistantNav.svelte'
import { markAssistantDeleting, clearAssistantDeleting } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant, setAssistantMemory } from 'src/ts/process/utility/assistants/assistantStore'
import { MAX_CONTAINER_BYTES, MAX_NOTES } from 'src/ts/process/utility/assistants/memoryModel'
import { createNote, suppressSource } from 'src/ts/process/utility/assistants/memoryStore'
import { createConversation, newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { DBState } from 'src/ts/stores.svelte'
import { formatWhen } from '../formatWhen'
import AssistantNotesManager from '../memory/AssistantNotesManager.svelte'
import MemoryDialogHost from '../memory/MemoryDialogHost.svelte'
import { resetMemoryDialogsForTests } from '../memory/memoryDialogs.svelte'

const text = language.utility.memory
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''
let B = ''
let errors: ReturnType<typeof vi.spyOn>

interface Stored { notes?: Array<Record<string, unknown>>, suppressed?: unknown[], legacyChats?: unknown, v?: number }
const container = () => DBState.db.utilityMemory as unknown as Stored | undefined
const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const allById = (root: ParentNode, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
const sheetButton = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((candidate) => candidate.textContent?.trim() === label)
const rowTexts = (root: ParentNode) => allById(root, 'manager-memory-note-text').map((element) => element.textContent)
const click = (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

function rawNote(id: string, assistantId: string, body: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id, assistantId, audience: 'private', author: { kind: 'user' }, text: body, createdAt: 1000, updatedAt: 1000, ...extra }
}

function seedRaw(notes: unknown[], extra: Record<string, unknown> = {}): void {
    DBState.db.utilityMemory = { v: 1, notes, ...extra } as never
}

function mountManager(assistantId: string = A, nav: AssistantNav = createAssistantNav(), label = 'Alpha'): { root: HTMLElement, nav: AssistantNav } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    nav.openNotes(assistantId)
    mounted.push({ instance: mount(AssistantNotesManager, { target, props: { nav, assistantId, assistantLabel: label } }), target })
    flushSync()
    return { root: target, nav }
}

function mountHost(): void {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(MemoryDialogHost, { target, props: { background: [] } }), target })
    flushSync()
}

function type(root: ParentNode, value: string): void {
    const field = root.querySelector('textarea')
    expect(field).toBeTruthy()
    field!.value = value
    field!.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

async function settle(): Promise<void> {
    for (let turn = 0; turn < 4; turn++) await Promise.resolve()
    flushSync()
}

/** The danger sheet ignores its primary button for the arm delay after opening. */
async function confirmDanger(label: string): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 320))
    sheetButton(label)?.click()
    await settle()
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    writerFault.on = false
    resetConversationWriter()
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'Alpha' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'Beta' }) as { id: string }).id
})
afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    document.body.innerHTML = ''
    errors.mockRestore()
    clearAssistantDeleting(A)
    writerFault.on = false
    resetConversationWriter()
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    DBState.db = {} as unknown as Database
})

describe('the list', () => {
    test('M13: shows only this assistant\'s notes, newest first, with the heading and the count', () => {
        createNote(A, 'first')
        createNote(B, 'other')
        createNote(A, 'second')
        const { root } = mountManager()

        expect(rowTexts(root)).toEqual(['second', 'first'])
        expect(byId(root, 'manager-memory-notes-heading')?.textContent).toBe(text.notesHeading('Alpha'))
        expect(byId(root, 'manager-memory-notes-count')?.textContent).toBe(text.summaryNotes(2))
        expect(byId(root, 'manager-memory-notes-heading')).toBe(document.activeElement)
    })

    test('the meta line names the author, the edit, a turned-off note and the source', () => {
        seedRaw([
            rawNote('n-1', A, 'by the assistant', { author: { kind: 'assistant', assistantId: A }, edited: { by: { kind: 'user' }, at: 2000 }, disabled: true, source: { conversationId: 'chat-gone', turnId: 't', rawHash: 'h' } }),
        ])
        const { root } = mountManager()

        const meta = byId(root, 'manager-memory-note-meta')?.textContent ?? ''
        expect(meta).toContain(text.authorAssistant)
        expect(meta).toContain(text.edited(formatWhen(2000)))
        expect(meta).toContain(text.noteOff)
        expect(meta).toContain(text.sourceGone)
        expect(byId(root, 'manager-memory-note-toggle-off')?.textContent).toBe(text.noteTurnOn)
    })

    test('the unreadable line counts only entries that carry this assistant\'s id', () => {
        seedRaw([
            rawNote('n-1', A, 'readable'),
            { v: 2, id: 'new-a1', assistantId: A, text: 'from a newer build' },
            { v: 2, id: 'new-a2', assistantId: A, text: 'from a newer build' },
            { v: 2, id: 'new-b1', assistantId: B, text: 'from a newer build' },
        ])

        expect(byId(mountManager(A).root, 'manager-memory-notes-unreadable')?.textContent).toBe(text.notesUnreadable(2))
        expect(byId(mountManager(B).root, 'manager-memory-notes-unreadable')?.textContent).toBe(text.notesUnreadable(1))
    })

    test('an empty list says so, offers Add, shows no search, filter or Delete all, and has its status region from mount', () => {
        const { root } = mountManager()

        expect(byId(root, 'manager-memory-notes-empty')?.textContent).toBe(text.notesEmpty)
        expect(byId(root, 'manager-memory-add')).not.toBeNull()
        expect(byId(root, 'manager-memory-search')).toBeNull()
        expect(byId(root, 'manager-memory-filter')).toBeNull()
        expect(byId(root, 'manager-memory-delete-all')).toBeNull()
        expect(byId(root, 'manager-memory-notes-notice')?.getAttribute('role')).toBe('status')
    })

    test('UM9: the visible text and the action names are bidi-escaped', () => {
        // Built from the code point so this file holds no bidi control character.
        const rlo = String.fromCharCode(0x202e)
        const bidi = `abc${rlo}def`
        seedRaw([rawNote('n-1', A, bidi)])
        const { root } = mountManager()

        expect(rowTexts(root)).toEqual(['abc\\u202edef'])
        const excerpt = byId(root, 'manager-memory-note-excerpt')
        expect(excerpt?.textContent).toBe('abc\\u202edef')
        const del = byId(root, 'manager-memory-note-delete')!
        const name = (del.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' ')
        expect(name).toBe(`${text.noteDelete} abc\\u202edef`)
        expect(name).not.toContain(rlo)
    })

    test('a long note is clamped and can be shown in full', () => {
        const long = 'x'.repeat(500)
        seedRaw([rawNote('n-1', A, long)])
        const { root } = mountManager()
        const body = byId(root, 'manager-memory-note-text')!

        expect(body.className).toContain('line-clamp-6')
        click(byId(root, 'manager-memory-note-expand'))
        expect(body.className).not.toContain('line-clamp-6')
        expect(byId(root, 'manager-memory-note-expand')?.textContent).toBe(text.noteShowLess)
    })
})

describe('add and edit', () => {
    test('M18/M19: with memory off, Add stores a note as the user, `notesOff` is shown and the status says it was added', () => {
        const { root, nav } = mountManager()

        expect(byId(root, 'manager-memory-notes-off')?.textContent).toBe(text.notesOff)
        click(byId(root, 'manager-memory-add'))
        expect(nav.editing).toBe('new')
        type(root, 'Prefers metric units')
        click(byId(root, 'manager-memory-note-save'))

        const stored = container()?.notes ?? []
        expect(stored).toHaveLength(1)
        expect(stored[0]).toMatchObject({ assistantId: A, text: 'Prefers metric units', author: { kind: 'user' } })
        expect(nav.editing).toBeNull()
        expect(byId(root, 'manager-memory-note-editor')).toBeNull()
        expect(rowTexts(root)).toEqual(['Prefers metric units'])
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.noteAdded)
        expect(document.activeElement).toBe(byId(root, 'manager-memory-add'))
    })

    test('with memory on, `notesOff` is not shown', () => {
        setAssistantMemory(A, true)
        const { root } = mountManager()

        expect(byId(root, 'manager-memory-notes-off')).toBeNull()
    })

    test('M20/M22: at the shared note cap the add is refused with the bound in the text, and the editor, the draft and the focus stay', () => {
        createNote(A, 'one')
        createNote(B, 'two')
        createNote(B, 'three')
        const before = JSON.stringify(container())
        const { root, nav } = mountManager()

        click(byId(root, 'manager-memory-add'))
        type(root, 'a fourth note')
        click(byId(root, 'manager-memory-note-save'))

        expect(MAX_NOTES).toBe(3)
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.fullNotes(3))
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).not.toContain('500')
        expect(JSON.stringify(container())).toBe(before)
        expect(nav.editing).toBe('new')
        expect(nav.drafts.get('new')).toBe('a fourth note')
        expect(root.querySelector('textarea')?.value).toBe('a fourth note')
    })

    test('a full container refuses the add with the size cap, naming the kilobytes', () => {
        seedRaw([{ v: 2, id: 'pad', assistantId: B, text: 'x'.repeat(MAX_CONTAINER_BYTES) }])
        const { root, nav } = mountManager()

        click(byId(root, 'manager-memory-add'))
        type(root, 'does not fit')
        click(byId(root, 'manager-memory-note-save'))

        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.fullSize(MAX_CONTAINER_BYTES / 1024))
        expect(nav.drafts.get('new')).toBe('does not fit')
        expect(container()?.notes).toHaveLength(1)
    })

    test('M14: an edit changes the text in place; the id, the creation time and an assistant author stay, and `edited` names the user', () => {
        seedRaw([rawNote('n-1', A, 'old text', { author: { kind: 'assistant', assistantId: A } })])
        const { root, nav } = mountManager()

        click(byId(root, 'manager-memory-note-edit'))
        expect(nav.editing).toBe('n-1')
        expect(root.querySelector('textarea')?.value).toBe('old text')
        type(root, 'new text')
        click(byId(root, 'manager-memory-note-save'))

        const stored = container()?.notes ?? []
        expect(stored).toHaveLength(1)
        expect(stored[0]).toMatchObject({ id: 'n-1', createdAt: 1000, text: 'new text', author: { kind: 'assistant', assistantId: A }, edited: { by: { kind: 'user' } } })
        expect(nav.editing).toBeNull()
        expect(rowTexts(root)).toEqual(['new text'])
        expect(document.activeElement).toBe(byId(root, 'manager-memory-note-edit'))
    })

    test('an edit that is refused because the note is gone shows the note-gone text and keeps the draft', () => {
        seedRaw([rawNote('n-1', A, 'old text')])
        const { root, nav } = mountManager()
        click(byId(root, 'manager-memory-note-edit'))
        type(root, 'edited elsewhere')

        // Another page removed the note's assistant; the writer refuses with the assistant-gone text.
        DBState.db.utilityAssistants = []
        flushSync()
        click(byId(root, 'manager-memory-note-save'))

        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.assistantGone)
        expect(nav.drafts.get('n-1')).toBe('edited elsewhere')
    })

    test('turn off and on write the flag and the button follows it', () => {
        seedRaw([rawNote('n-1', A, 'a note')])
        const { root } = mountManager()

        click(byId(root, 'manager-memory-note-toggle-off'))
        expect(container()?.notes?.[0]?.disabled).toBe(true)
        expect(byId(root, 'manager-memory-note-toggle-off')?.textContent).toBe(text.noteTurnOn)
        expect(byId(root, 'manager-memory-note-meta')?.textContent).toContain(text.noteOff)

        click(byId(root, 'manager-memory-note-toggle-off'))
        expect(container()?.notes?.[0]).not.toHaveProperty('disabled')
        expect(byId(root, 'manager-memory-note-toggle-off')?.textContent).toBe(text.noteTurnOff)
    })
})

describe('delete', () => {
    test('Delete asks first with the excerpt; Cancel changes nothing; confirming removes the note', async () => {
        mountHost()
        seedRaw([rawNote('n-1', A, 'keep me around')])
        const { root } = mountManager()

        click(byId(root, 'manager-memory-note-delete'))
        expect(dialog()?.textContent).toContain(text.deleteNoteTitle)
        expect(dialog()?.textContent).toContain('keep me around')
        sheetButton(language.cancel)?.click()
        await settle()
        expect(container()?.notes).toHaveLength(1)
        expect(dialog()).toBeNull()

        click(byId(root, 'manager-memory-note-delete'))
        sheetButton(text.deleteNoteDo)?.click()
        await settle()
        expect(container()?.notes).toHaveLength(0)
        expect(byId(root, 'manager-memory-notes-empty')).not.toBeNull()
    })

    test('the sheet excerpt is the first 120 code points', async () => {
        mountHost()
        seedRaw([rawNote('n-1', A, '😀'.repeat(130))])
        const { root } = mountManager()

        click(byId(root, 'manager-memory-note-delete'))
        expect(dialog()?.textContent).toContain('😀'.repeat(120))
        expect(dialog()?.textContent).not.toContain('😀'.repeat(121))
    })

    test('after a delete focus moves to the next row\'s first action, and to the heading after the last row', async () => {
        mountHost()
        createNote(A, 'one')
        createNote(A, 'two')
        const { root } = mountManager()

        // Newest first: "two" is the first row, "one" the next.
        click(allById(root, 'manager-memory-note-delete')[0])
        sheetButton(text.deleteNoteDo)?.click()
        await vi.waitFor(() => expect(rowTexts(root)).toEqual(['one']))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'manager-memory-note-edit')))

        click(byId(root, 'manager-memory-note-delete'))
        sheetButton(text.deleteNoteDo)?.click()
        await vi.waitFor(() => expect(byId(root, 'manager-memory-notes-empty')).not.toBeNull())
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'manager-memory-notes-heading')))
    })

    test('M48/M54: with no host the delete shows the failed text and the note stays', async () => {
        seedRaw([rawNote('n-1', A, 'stays')])
        const { root } = mountManager()

        click(byId(root, 'manager-memory-note-delete'))
        await settle()
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.failed)
        expect(container()?.notes).toHaveLength(1)
    })
})

describe('delete all', () => {
    test('M15: Cancel keeps every note', async () => {
        mountHost()
        createNote(A, 'one')
        createNote(A, 'two')
        const { root } = mountManager()

        click(byId(root, 'manager-memory-delete-all'))
        expect(dialog()).not.toBeNull()
        sheetButton(language.cancel)?.click()
        await settle()
        expect(container()?.notes).toHaveLength(2)
        expect(rowTexts(root)).toHaveLength(2)
    })

    test('Cancel on Delete all keeps an open Edit editor and its draft', async () => {
        mountHost()
        seedRaw([rawNote('n-1', A, 'one'), rawNote('n-2', A, 'two')])
        const { root, nav } = mountManager()
        click(byId(root, 'manager-memory-note-edit'))
        const editing = nav.editing
        expect(editing).not.toBeNull()
        type(root, 'half-written')

        click(byId(root, 'manager-memory-delete-all'))
        sheetButton(language.cancel)?.click()
        await settle()

        expect(nav.editing).toBe(editing)
        expect(root.querySelector('textarea')?.value).toBe('half-written')
        expect(container()?.notes).toHaveLength(2)
    })

    test('M16/M17: the danger sheet names the count and the kept line only with unreadable notes; confirming leaves them, the suppressions and the other assistant\'s notes', async () => {
        mountHost()
        seedRaw([
            rawNote('n-1', A, 'one'),
            rawNote('n-2', A, 'two'),
            { v: 2, id: 'new-a', assistantId: A, text: 'from a newer build' },
            rawNote('n-3', B, 'other'),
        ])
        suppressSource(A, { conversationId: 'chat-1', rawHash: 'h-1' })
        const { root } = mountManager()

        click(byId(root, 'manager-memory-delete-all'))
        const sheet = dialog()?.textContent ?? ''
        expect(sheet).toContain(text.clearTitle('Alpha'))
        expect(sheet).toContain(text.clearCount(2))
        expect(sheet).toContain(text.clearKeepsNewer(1))
        await confirmDanger(text.clearAll)

        const stored = container()?.notes ?? []
        expect(stored.map((note) => note.id)).toEqual(['new-a', 'n-3'])
        expect(container()?.suppressed).toHaveLength(1)
        expect(byId(root, 'manager-memory-notes-empty')).not.toBeNull()
        expect(byId(root, 'manager-memory-notes-unreadable')?.textContent).toBe(text.notesUnreadable(1))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'manager-memory-notes-heading')))
    })

    test('a confirmed Delete all with an Edit editor open closes it without the note-gone text', async () => {
        mountHost()
        seedRaw([rawNote('n-1', A, 'one'), rawNote('n-2', A, 'two')])
        const { root, nav } = mountManager()
        click(byId(root, 'manager-memory-note-edit'))
        type(root, 'half-written')

        click(byId(root, 'manager-memory-delete-all'))
        await confirmDanger(text.clearAll)

        expect(container()?.notes ?? []).toHaveLength(0)
        expect(nav.editing).toBeNull()
        expect(byId(root, 'manager-memory-notes-notice')?.textContent ?? '').toBe('')
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'manager-memory-notes-heading')))
    })

    test('without unreadable notes the sheet has no kept line', () => {
        mountHost()
        createNote(A, 'one')
        const { root } = mountManager()

        click(byId(root, 'manager-memory-delete-all'))
        expect(dialog()?.textContent).toContain(text.clearCount(1))
        expect(dialog()?.textContent).not.toContain(text.clearKeepsNewer(1))
    })

    test('with no host the failed text shows and the notes stay', async () => {
        createNote(A, 'one')
        const { root } = mountManager()

        click(byId(root, 'manager-memory-delete-all'))
        await settle()
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.failed)
        expect(container()?.notes).toHaveLength(1)
    })
})

describe('states', () => {
    test('an inert container shows the explanation only, with no controls', () => {
        DBState.db.utilityMemory = { v: 2 } as never
        const { root } = mountManager()

        expect(byId(root, 'manager-memory-notes-newer')?.textContent).toBe(text.newerContainer)
        for (const id of ['manager-memory-add', 'manager-memory-search', 'manager-memory-filter', 'manager-memory-delete-all', 'manager-memory-notes-count']) {
            expect(byId(root, id), id).toBeNull()
        }
    })

    test('with an unreadable answer about older chats the manager stays fully usable', () => {
        seedRaw([], { legacyChats: { v: 2 } })
        const { root } = mountManager()

        click(byId(root, 'manager-memory-add'))
        type(root, 'still works')
        click(byId(root, 'manager-memory-note-save'))
        expect(container()?.notes).toHaveLength(1)
        expect(container()?.legacyChats).toEqual({ v: 2 })
    })

    test('while the assistant is being deleted a write is refused with the deleting text', () => {
        seedRaw([rawNote('n-1', A, 'a note')])
        const { root } = mountManager()
        markAssistantDeleting(A)

        click(byId(root, 'manager-memory-note-toggle-off'))
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.deleting)
        expect(container()?.notes?.[0]).not.toHaveProperty('disabled')
    })

    test('a note removed by another page while its editor is open closes the editor and its draft', () => {
        seedRaw([rawNote('n-1', A, 'a note')])
        const { root, nav } = mountManager()
        click(byId(root, 'manager-memory-note-edit'))
        type(root, 'half done')

        seedRaw([])
        flushSync()
        expect(nav.editing).toBeNull()
        expect(nav.drafts.size).toBe(0)
        expect(byId(root, 'manager-memory-note-editor')).toBeNull()
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.noteGone)
    })

    test('an Add editor closed because the container turned unusable says so in the status region', () => {
        const { root, nav } = mountManager()
        click(byId(root, 'manager-memory-add'))
        type(root, 'half done')

        DBState.db.utilityMemory = { v: 2 } as never
        flushSync()
        expect(nav.editing).toBeNull()
        expect(nav.drafts.size).toBe(0)
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.newerContainer)
    })

    test('the header count is hidden while there is no readable note, and shown with one', () => {
        const { root } = mountManager()
        expect(byId(root, 'manager-memory-notes-count')).toBeNull()
        expect(byId(root, 'manager-memory-notes-empty')?.textContent).toBe(text.notesEmpty)

        createNote(A, 'one')
        flushSync()
        expect(byId(root, 'manager-memory-notes-count')?.textContent).toBe(text.summaryNotes(1))
    })

    test('a throwing turn-off write is caught, logged and shown as the failure text', () => {
        seedRaw([rawNote('n-1', A, 'a note')])
        const { root } = mountManager()
        writerFault.on = true

        click(byId(root, 'manager-memory-note-toggle-off'))
        expect(byId(root, 'manager-memory-notes-notice')?.textContent).toBe(text.refusal.failed)
        expect(errors).toHaveBeenCalled()
    })

    test('a source chat title is bidi-escaped in the meta line', () => {
        const record = newConversationRecord({ workspaceId: null, preset: null, firstText: 'x', at: 5000 })
        record.title = `${String.fromCharCode(0x202e)}evil`
        expect(createConversation({ id: 'chat-1', record, turns: [] }).ok).toBe(true)
        seedRaw([rawNote('n-1', A, 'a note', { source: { conversationId: 'chat-1', turnId: 't-1', rawHash: 'h-1' } })])
        const { root } = mountManager()

        const meta = byId(root, 'manager-memory-note-meta')?.textContent ?? ''
        expect(meta).toContain(text.sourceChat('\\u202eevil'))
        expect(meta).not.toContain(String.fromCharCode(0x202e))
    })
})
