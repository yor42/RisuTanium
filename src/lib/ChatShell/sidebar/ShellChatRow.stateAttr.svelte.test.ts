// @vitest-environment jsdom

/**
 * The state attribute of `ShellChatRow.svelte` (#654 V-4): the open row carries `data-current="true"` beside its ARIA, a closed row
 * carries no state attribute, and the row never takes `data-selected`. The row is mounted alone over a real `$state` chat.
 *
 * Labels: "reproducer" fails on the markup before V-4 (no attribute exists), "guard" passes before and after.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Chat, Database } from '../../../ts/storage/database.svelte'
import type { ListEditing } from '../../../ts/chatShell/chatListEdits'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import ShellChatRow from './ShellChatRow.svelte'

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

const editing = {
    renamingChat: null,
    menu: null,
    openChatMenu: () => {},
    commitChatName: () => {},
    cancelRename: () => {},
} as unknown as ListEditing

function makeChat(id: string): Chat {
    const chat = $state({ id, name: `chat ${id}`, message: [{ role: 'user', data: 'hi', time: 1 }], note: '', localLore: [], fmIndex: -1 })
    return chat as unknown as Chat
}

function mountRow(open: boolean): HTMLElement {
    DBState.db = { characters: [], language: 'en' } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ShellChatRow, {
        target,
        props: { chat: makeChat('a'), chaId: 'c0', index: 0, open, tabbable: true, level: 1, posinset: 1, setsize: 1, editing, onopen: () => {} },
    }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

const rowOf = (target: HTMLElement): HTMLElement => target.querySelector<HTMLElement>('[data-part="chat-row"]')!

describe('chat-row state attribute', () => {
    test('reproducer: the open row carries data-current="true" and matches the pack selector, with its ARIA unchanged', () => {
        const row = rowOf(mountRow(true))
        expect(row.getAttribute('data-current')).toBe('true')
        expect(row.matches('[data-part="chat-row"][data-current]')).toBe(true)
        expect(row.hasAttribute('data-selected')).toBe(false)
        expect(row.getAttribute('aria-selected')).toBe('true')
        expect(row.getAttribute('aria-current')).toBe('page')
    })

    test('guard: a closed row carries no state attribute, and its ARIA is unchanged', () => {
        const row = rowOf(mountRow(false))
        expect(row.hasAttribute('data-current')).toBe(false)
        expect(row.hasAttribute('data-selected')).toBe(false)
        expect(row.matches('[data-part="chat-row"][data-current]')).toBe(false)
        expect(row.getAttribute('aria-selected')).toBe('false')
        expect(row.hasAttribute('aria-current')).toBe(false)
    })
})
