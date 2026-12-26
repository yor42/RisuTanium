// @vitest-environment jsdom

/**
 * How an opening ends when the page is left: the real leave rule (`saveOnHide`) with the real leave flushes, and
 * the real chat surface. The persistence modules behind the save request, `chatOpened` and the database are
 * doubles.
 *
 * Labels: U = unit test of new behaviour.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    opened: false,
    db: { characters: [] as Array<{ chaId: string, chatPage: number, chats: Array<{ id: string }> }> },
}))

vi.mock('src/ts/gui/chatOpened', () => ({ chatOpened: () => h.opened }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({}),
    }
})
vi.mock('src/ts/globalApi.svelte', () => ({ hasUnsavedSaveMarks: () => false, requestNetSweep: () => {}, requestSaveNow: () => {} }))
vi.mock('src/ts/storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('src/ts/draftContentOrphanGate', () => ({ flushPersistedDrafts: () => false }))

import { armChatOpening, resetChatOpeningForTests } from './chatOpening'
import { noteChatParse } from './chatOpeningState.svelte'
import { flushBeforeLeaving, installSaveOnHide, type SaveOnHideDeps } from './process/saveOnHide'
import { runLeaveFlushes } from './process/leaveFlush'
import { selectedCharID, settingsOpen } from './stores.svelte'
import { installChatSurface, resetChatSurfaceForTests } from '../lib/ChatScreens/chatSurface.svelte'

const select = selectedCharID as unknown as ReturnType<typeof writable<number>>
const KEY = 'risutanium.chat.opening'
const MARK = JSON.stringify([{ chaId: 'a', chatId: 'a1' }])

let visibility: DocumentVisibilityState = 'visible'
const deps: SaveOnHideDeps = {
    doc: document,
    win: window,
    kinds: () => [],
    streams: () => [],
    unsaved: () => false,
    mark: () => {},
    saveNow: () => {},
    leaveFlush: runLeaveFlushes,
}
let stopSaveOnHide: () => void = () => {}

function setVisibility(state: DocumentVisibilityState): void {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
}

const ends: Array<[string, () => void]> = [
    ['the page is hidden', () => setVisibility('hidden')],
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    ['the quit flush', () => flushBeforeLeaving(deps)],
    ['Home', () => select.set(-1)],
    ['another chat', () => { h.db.characters[0].chatPage = 1; vi.advanceTimersByTime(500) }],
    ['Settings', () => settingsOpen.set(true)],
]

beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    visibility = 'visible'
    localStorage.clear()
    h.opened = false
    h.db.characters = [{ chaId: 'a', chatPage: 0, chats: [{ id: 'a1' }, { id: 'a2' }] }]
    select.set(-1)
    settingsOpen.set(false)
    installChatSurface()
    resetChatOpeningForTests()
    armChatOpening()
    stopSaveOnHide = installSaveOnHide(deps)
    select.set(0)
})

afterEach(() => {
    stopSaveOnHide()
    resetChatOpeningForTests()
    resetChatSurfaceForTests()
    settingsOpen.set(false)
    Reflect.deleteProperty(document, 'visibilityState')
    vi.useRealTimers()
})

describe('U T5: an opening that ends normally leaves no entry', () => {
    test.each(ends)('%s', (_name, end) => {
        noteChatParse()
        expect(localStorage.getItem(KEY)).toBe(MARK)
        end()
        expect(localStorage.getItem(KEY)).toBeNull()
    })

    test('after a normal opening, Home and back to the same chat marks again at its first parse', () => {
        noteChatParse()
        h.opened = true
        vi.advanceTimersByTime(500)
        select.set(-1)
        select.set(0)
        noteChatParse()
        expect(localStorage.getItem(KEY)).toBe(MARK)
    })
})

describe('U T6: after the quit flush the ticks do not add the entry again', () => {
    test('two seconds of ticks while visible', () => {
        noteChatParse()
        flushBeforeLeaving(deps)
        vi.advanceTimersByTime(2000)
        expect(localStorage.getItem(KEY)).toBeNull()
    })
})

describe('U T7: visibility', () => {
    test('hidden then visible while opening adds the entry again', () => {
        noteChatParse()
        setVisibility('hidden')
        expect(localStorage.getItem(KEY)).toBeNull()
        setVisibility('visible')
        expect(localStorage.getItem(KEY)).toBe(MARK)
    })

    test('hidden from the start writes nothing', () => {
        visibility = 'hidden'
        noteChatParse()
        vi.advanceTimersByTime(2000)
        expect(localStorage.getItem(KEY)).toBeNull()
    })
})

describe('U T8: an entry from before this opening', () => {
    test.each(ends)('%s keeps it', (_name, end) => {
        localStorage.setItem(KEY, MARK)
        noteChatParse()
        end()
        expect(localStorage.getItem(KEY)).toBe(MARK)
    })
})
