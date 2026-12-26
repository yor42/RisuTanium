// @vitest-environment jsdom

/**
 * `selectNothing()`: the dialogs that read the selected chat close before the selection moves. The memory
 * dialog is the real `MemoryModalHost`, the bookmark list is its open flag.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        hypaV3ModalOpen: writable(false),
        bookmarkListOpen: writable(false),
        PlaygroundStore: writable(0),
        OpenRealmStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { bookmarkListOpen, hypaV3ModalOpen, OpenRealmStore, selectedCharID } from 'src/ts/stores.svelte'
import { selectNothing, openPlainChat } from 'src/ts/plainChat'
import { pendingChatQuestion, plainChatTarget, setPendingChatQuestion } from 'src/ts/chatOpeningState.svelte'

describe('U: selecting nothing', () => {
    afterEach(() => {
        hypaV3ModalOpen.set(false)
        bookmarkListOpen.set(false)
    })

    test('the dialogs close while the character is still selected', () => {
        selectedCharID.set(2)
        hypaV3ModalOpen.set(true)
        bookmarkListOpen.set(true)
        const seen: Array<[boolean, boolean]> = []
        const stop = selectedCharID.subscribe((id) => {
            if (id === -1) {
                seen.push([get(hypaV3ModalOpen), get(bookmarkListOpen)])
            }
        })

        selectNothing()
        stop()

        expect(seen).toEqual([[false, false]])
        expect(get(selectedCharID)).toBe(-1)
    })

    test('openPlainChat withdraws a question, selects nothing and sets the target', () => {
        const controller = new AbortController()
        setPendingChatQuestion({ chaId: 'a', chatId: 'c', askedBy: 'chat', controller })
        selectedCharID.set(0)

        openPlainChat('a', 'c')

        expect(controller.signal.aborted).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
        expect(plainChatTarget()).toEqual({ chaId: 'a', chatId: 'c' })
        expect(pendingChatQuestion()?.chaId).toBe('a')
    })

    test('the view ends when the Realm opens, which changes no selection', () => {
        openPlainChat('a', 'c')

        OpenRealmStore.set(true)

        expect(plainChatTarget()).toBeNull()
        OpenRealmStore.set(false)
    })
})
