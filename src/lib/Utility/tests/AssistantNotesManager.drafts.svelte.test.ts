// @vitest-environment jsdom

/**
 * T-2e: the editor's drafts, Back and Escape. NEW (no pre-fix base): its value is the mutants it kills. M26 (Back discards the
 * draft), M27 (Add restores another note's draft), M28 (Save leaves the draft), M45 (the editor does not stop Escape's
 * propagation), M52 (the editor closes on Escape while the IME composes), UM12 (`back()` skips the editor) and UM19 (the notes
 * manager's teardown clears the open editor or the drafts) turn it red. "Back" is `nav.back()` on a real nav, the one path the
 * header Back and the device Back both take.
 *
 * REAL: the manager, the editor, the nav, the memory writers. MOCKED: `stores.svelte`.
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

import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { createAssistantNav, type AssistantNav } from 'src/ts/manager/assistantNav.svelte'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { createNote } from 'src/ts/process/utility/assistants/memoryStore'
import { DBState } from 'src/ts/stores.svelte'
import AssistantNotesManager from '../memory/AssistantNotesManager.svelte'
import { resetMemoryDialogsForTests } from '../memory/memoryDialogs.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
let A = ''
let N1 = ''

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const container = () => DBState.db.utilityMemory as unknown as { notes?: Array<Record<string, unknown>> } | undefined
const click = (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

function mountManager(nav: AssistantNav, target?: HTMLElement): { root: HTMLElement, instance: object } {
    const root = target ?? document.createElement('div')
    document.body.appendChild(root)
    const instance = mount(AssistantNotesManager, { target: root, props: { nav, assistantId: A, assistantLabel: 'Alpha' } })
    mounted.push({ instance, target: root })
    flushSync()
    return { root, instance }
}

function freshNav(): AssistantNav {
    const nav = createAssistantNav()
    nav.openDetail(A)
    nav.openNotes(A)
    return nav
}

function type(root: ParentNode, value: string): void {
    const field = root.querySelector('textarea')!
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

const field = (root: ParentNode) => root.querySelector('textarea') as HTMLTextAreaElement

function escape(from: Element, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init })
    from.dispatchEvent(event)
    flushSync()
    return event
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    resetBackHandlersForTests()
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'Alpha' }) as { id: string }).id
    N1 = (createNote(A, 'stored text') as { id: string }).id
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

describe('Back', () => {
    test('M26/UM12: Back closes the editor first and keeps the draft; reopening restores it', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        type(root, 'half a thought')
        expect(nav.drafts.get('new')).toBe('half a thought')

        expect(nav.back()).toBe(true)
        flushSync()
        expect(nav.editing).toBeNull()
        expect(nav.notesFor).toBe(A)
        expect(byId(root, 'manager-memory-note-editor')).toBeNull()
        expect(nav.drafts.get('new')).toBe('half a thought')

        click(byId(root, 'manager-memory-add'))
        expect(field(root).value).toBe('half a thought')
    })

    test('the draft is written on every input, before any close', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))

        type(root, 'a')
        expect(nav.drafts.get('new')).toBe('a')
        type(root, 'ab')
        expect(nav.drafts.get('new')).toBe('ab')
    })

    test('M27: the Add draft and a note\'s draft are separate', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-note-edit'))
        type(root, 'edit draft of the note')
        nav.back()
        flushSync()

        click(byId(root, 'manager-memory-add'))
        expect(field(root).value).toBe('')
        type(root, 'add draft')
        nav.back()
        flushSync()

        click(byId(root, 'manager-memory-note-edit'))
        expect(field(root).value).toBe('edit draft of the note')
        expect(nav.drafts.get('new')).toBe('add draft')
    })

    test('Back that closes the notes view clears the drafts', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        type(root, 'gone with the view')

        nav.back()
        nav.back()
        expect(nav.notesFor).toBeNull()
        expect(nav.drafts.size).toBe(0)
    })
})

describe('Save and Cancel', () => {
    test('M28: Save deletes the draft and closes the editor', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        type(root, 'saved text')

        click(byId(root, 'manager-memory-note-save'))
        expect(container()?.notes).toHaveLength(2)
        expect(nav.drafts.has('new')).toBe(false)
        expect(nav.editing).toBeNull()

        click(byId(root, 'manager-memory-add'))
        expect(field(root).value).toBe('')
    })

    test('Cancel discards the draft and closes the editor', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-note-edit'))
        type(root, 'abandoned edit')

        click(byId(root, 'manager-memory-note-cancel'))
        expect(nav.drafts.has(N1)).toBe(false)
        expect(nav.editing).toBeNull()
        expect(container()?.notes?.[0]?.text).toBe('stored text')
        click(byId(root, 'manager-memory-note-edit'))
        expect(field(root).value).toBe('stored text')
    })
})

describe('Escape', () => {
    test('M45: Escape in the editor closes it, keeps the draft and never reaches a document listener', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        type(root, 'kept by Escape')
        const spy = vi.fn()
        document.addEventListener('keydown', spy)

        const event = escape(field(root))
        document.removeEventListener('keydown', spy)
        expect(spy).not.toHaveBeenCalled()
        expect(event.defaultPrevented).toBe(true)
        expect(nav.editing).toBeNull()
        expect(nav.drafts.get('new')).toBe('kept by Escape')
        expect(nav.notesFor).toBe(A)
    })

    test('M45: Escape on Save or Cancel is consumed the same way', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        const spy = vi.fn()
        document.addEventListener('keydown', spy)

        escape(byId(root, 'manager-memory-note-cancel')!)
        document.removeEventListener('keydown', spy)
        expect(spy).not.toHaveBeenCalled()
        expect(nav.editing).toBeNull()
    })

    test('M52: while the IME composes, Escape does not close the editor and still does not reach a document listener', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        const spy = vi.fn()
        document.addEventListener('keydown', spy)

        const event = escape(field(root), { isComposing: true })
        document.removeEventListener('keydown', spy)
        expect(spy).not.toHaveBeenCalled()
        expect(event.defaultPrevented).toBe(false)
        expect(nav.editing).toBe('new')
        expect(byId(root, 'manager-memory-note-editor')).not.toBeNull()
    })

    test('a key other than Escape is left alone', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        const spy = vi.fn()
        document.addEventListener('keydown', spy)

        field(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }))
        document.removeEventListener('keydown', spy)
        expect(spy).toHaveBeenCalledTimes(1)
        expect(nav.editing).toBe('new')
    })

    test('focus returns to the Add button after Escape', () => {
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        expect(document.activeElement).toBe(field(root))

        escape(field(root))
        expect(document.activeElement).toBe(byId(root, 'manager-memory-add'))
    })
})

describe('the editor keeps itself on screen', () => {
    let scroll: ReturnType<typeof vi.fn>
    let viewport: EventTarget

    beforeEach(() => {
        scroll = vi.fn()
        viewport = new EventTarget()
        Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true, writable: true })
        Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
    })
    afterEach(() => {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
        Reflect.deleteProperty(window, 'visualViewport')
    })

    test('focus inside the editor scrolls its root into view, nearest and never smooth', () => {
        const { root } = mountManager(freshNav())
        click(byId(root, 'manager-memory-add'))
        scroll.mockClear()

        byId(root, 'manager-memory-note-save')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        expect(scroll).toHaveBeenCalledTimes(1)
        expect(scroll.mock.contexts[0]).toBe(byId(root, 'manager-memory-note-editor'))
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' })
    })

    test('a viewport resize scrolls only while the focus is inside the editor', () => {
        const { root } = mountManager(freshNav())
        click(byId(root, 'manager-memory-add'))
        scroll.mockClear()

        viewport.dispatchEvent(new Event('resize'))
        expect(scroll).toHaveBeenCalledTimes(1)

        ;(document.activeElement as HTMLElement).blur()
        viewport.dispatchEvent(new Event('resize'))
        expect(scroll).toHaveBeenCalledTimes(1)
    })

    test('the listeners are gone once the editor closes', () => {
        const added = vi.spyOn(viewport, 'addEventListener')
        const removed = vi.spyOn(viewport, 'removeEventListener')
        const nav = freshNav()
        const { root } = mountManager(nav)
        click(byId(root, 'manager-memory-add'))
        expect(added).toHaveBeenCalledWith('resize', expect.any(Function))
        nav.back()
        flushSync()

        expect(removed).toHaveBeenCalledTimes(added.mock.calls.length)
        for (const [name, handler] of added.mock.calls) expect(removed).toHaveBeenCalledWith(name, handler)
    })
})

describe('unmount (a switch to the presets tab)', () => {
    test('UM19: unmounting the notes manager keeps the open editor and the drafts, and a remount shows the editor with the draft', async () => {
        const nav = freshNav()
        const first = mountManager(nav)
        click(byId(first.root, 'manager-memory-add'))
        type(first.root, 'across a tab round trip')

        await unmount(first.instance as never)
        mounted.splice(0)
        first.root.remove()
        expect(nav.editing).toBe('new')
        expect(nav.drafts.get('new')).toBe('across a tab round trip')

        const second = mountManager(nav)
        expect(byId(second.root, 'manager-memory-note-editor')).not.toBeNull()
        expect(field(second.root).value).toBe('across a tab round trip')
    })

    test('UM19: an edit draft survives the same way', async () => {
        const nav = freshNav()
        const first = mountManager(nav)
        click(byId(first.root, 'manager-memory-note-edit'))
        type(first.root, 'edit across a round trip')

        await unmount(first.instance as never)
        mounted.splice(0)
        first.root.remove()
        expect(nav.editing).toBe(N1)

        const second = mountManager(nav)
        expect(field(second.root).value).toBe('edit across a round trip')
    })
})
