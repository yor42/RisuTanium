// @vitest-environment jsdom

/**
 * The REAL `Others/BookmarkList.svelte`: every icon-only control is named, every glyph is hidden, the
 * expand-all button is named by the action it performs, each row exposes `aria-expanded`, and a row
 * toggles from the keyboard only when the key reaches the row itself, never from a control nested in
 * it. The list uses scheme tokens except for the `bg-black/50` scrim.
 *
 * MOCKED: `Chat.svelte` (a marker element stands for an expanded row), the image lookups, the process
 * modules and the parser; the stores and `src/ts/util` are the real ones.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../ChatScreens/Chat.svelte', () => ({
    default: (anchor: Comment) => {
        const marker = document.createElement('div')
        marker.setAttribute('data-part', 'chat-standin')
        anchor.parentNode?.insertBefore(marker, anchor)
        return { destroy: () => {} }
    },
}))
vi.mock('src/ts/media/charImageLookups', () => ({
    useCharImageLookups: () => ({ get: () => '' }),
}))
vi.mock('src/ts/process/composerActions.svelte', () => ({
    branchAt: vi.fn(),
    isComposerBusy: () => false, isComposerBusyIn: () => false,
}))
vi.mock('src/ts/process/index.svelte', () => ({
    doingChat: writable(false),
}))
vi.mock('src/ts/parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    ParseMarkdown: vi.fn(async (text: string) => text),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('src/ts/alert', () => ({
    alertInput: vi.fn(async () => ''),
}))

import { DBState, bookmarkListOpen, selectedCharID } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { controlName, exposedIcons, paletteClasses, unnamedControls } from 'src/lib/a11yNames.test-helpers'
import BookmarkList from './BookmarkList.svelte'

let target: HTMLElement | null = null
let instance: ReturnType<typeof mount> | null = null

function showList(bookmarks: string[] = ['m0', 'm1']): HTMLElement {
    DBState.db = {
        characters: [{
            chaId: 'c0', name: 'Char', type: 'character', chatPage: 0, image: '', largePortrait: false,
            chats: [{
                id: 'chat-0', name: 'chat', note: '', localLore: [], scriptstate: {},
                message: [
                    { role: 'user', data: 'first message text', chatId: 'm0' },
                    { role: 'char', data: 'second message text', chatId: 'm1' },
                ],
                bookmarks,
                bookmarkNames: {},
            }],
        }],
        personas: [], selectedPersona: 0,
    } as never
    selectedCharID.set(0)
    bookmarkListOpen.set(true)
    target = document.createElement('div')
    document.body.appendChild(target)
    instance = mount(BookmarkList, { target, props: {} })
    flushSync()
    return target
}

afterEach(async () => {
    if (instance) await unmount(instance)
    target?.remove()
    instance = null
    target = null
    bookmarkListOpen.set(false)
})

const headerButtons = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('div.ml-auto > button'))
const rows = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('div[role="button"]'))
const nested = (root: HTMLElement, row: number) => Array.from(rows(root)[row].querySelectorAll<HTMLElement>('button'))
const key = (name: string) => new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })

describe('BookmarkList accessible names', () => {
    test('regression reproducer: every control is named and every glyph hidden', () => {
        const root = showList()
        expect(unnamedControls(root)).toEqual([])
        expect(exposedIcons(root)).toEqual([])
    })

    test('regression reproducer: the controls carry the meaning-bearing names', () => {
        const root = showList()
        expect(headerButtons(root).map(controlName)).toEqual([language.sortByAddedOrder, language.expandAll, language.uiCommon.close])
        expect(nested(root, 0).map(controlName)).toEqual([language.goToChat, language.chatShellMoreActions])
    })

    test('regression reproducer: expand all renames its button to the next action and expands every row', () => {
        const root = showList()
        expect(rows(root).map((row) => row.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
        headerButtons(root)[1].click()
        flushSync()
        expect(controlName(headerButtons(root)[1])).toBe(language.collapseAll)
        expect(rows(root).map((row) => row.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
        expect(exposedIcons(root)).toEqual([])
    })
})

describe('BookmarkList order and row menu', () => {
    const rowTexts = (root: HTMLElement) => rows(root).map((row) => row.querySelector('[data-part="modal-text"]')?.textContent ?? '')

    test('regression reproducer: rows follow message order by default and the header button switches to added order and back', () => {
        const root = showList(['m1', 'm0'])
        expect(rowTexts(root)).toEqual(['#0first message text', '#1second message text'])
        headerButtons(root)[0].click()
        flushSync()
        expect(rowTexts(root)).toEqual(['#1second message text', '#0first message text'])
        expect(controlName(headerButtons(root)[0])).toBe(language.sortByMessageOrder)
        headerButtons(root)[0].click()
        flushSync()
        expect(rowTexts(root)).toEqual(['#0first message text', '#1second message text'])
    })

    test('regression reproducer: rename and remove sit in a menu the more button opens, and remove drops the bookmark', () => {
        const root = showList()
        expect(root.querySelector('[role="menu"]')).toBeNull()
        nested(root, 0)[1].click()
        flushSync()
        const items = Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        expect(items.map(controlName)).toEqual([language.chatShellRename, language.remove])
        expect(nested(root, 0)[1].getAttribute('aria-expanded')).toBe('true')
        items[1].click()
        flushSync()
        expect(rows(root)).toHaveLength(1)
        expect(root.querySelector('[role="menu"]')).toBeNull()
    })

    test('regression reproducer: Escape closes an open menu first and the list only on the next press', () => {
        const root = showList()
        nested(root, 0)[1].click()
        flushSync()
        window.dispatchEvent(key('Escape'))
        flushSync()
        expect(root.querySelector('[role="menu"]')).toBeNull()
        expect(get(bookmarkListOpen)).toBe(true)
        window.dispatchEvent(key('Escape'))
        flushSync()
        expect(get(bookmarkListOpen)).toBe(false)
    })
})

describe('BookmarkList keyboard', () => {
    test.each(['Enter', ' '])('regression reproducer: %j on the row itself expands it', (name) => {
        const root = showList()
        rows(root)[0].dispatchEvent(key(name))
        flushSync()
        expect(rows(root)[0].getAttribute('aria-expanded')).toBe('true')
        expect(root.querySelectorAll('[data-part="chat-standin"]')).toHaveLength(1)
    })

    test('regression reproducer: Enter on a control nested in the row does not toggle the row', () => {
        const root = showList()
        const more = nested(root, 0)[1]
        more.dispatchEvent(key('Enter'))
        flushSync()
        expect(root.querySelectorAll('[data-part="chat-standin"]')).toHaveLength(0)
        expect(rows(root)[0].getAttribute('aria-expanded')).toBe('false')
    })

    test('compatibility guard (passes before and after): Space on a nested control does not toggle the row', () => {
        const root = showList()
        nested(root, 0)[1].dispatchEvent(key(' '))
        flushSync()
        expect(root.querySelectorAll('[data-part="chat-standin"]')).toHaveLength(0)
    })
})

describe('BookmarkList colour', () => {
    test('regression reproducer: only the scrim remains of the default palette and the remove button is in the danger token in the menu', () => {
        const root = showList()
        nested(root, 0)[1].click()
        flushSync()
        expect(paletteClasses(root, { allow: [/^bg-black\/50$/] })).toEqual([])
        const items = Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        expect(items[1].classList.contains('text-draculared')).toBe(true)
    })
})
