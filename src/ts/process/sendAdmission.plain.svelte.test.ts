/**
 * The send gate over the chat shown as plain text: real `sendAdmission`, real plain-view state.
 *
 * Labels: U = unit test of new behaviour.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../stores.svelte'), () => {
    const state = $state({ db: {} })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        PlaygroundStore: writable(0),
        OpenRealmStore: writable(false),
        hypaV3ModalOpen: writable(false),
        bookmarkListOpen: writable(false),
    } as unknown as typeof import('../stores.svelte')
})

import { selectedCharID } from '../stores.svelte'
import { closePlainChat, openPlainChat } from '../plainChat'
import { newSendRefusalIn, sendRefusalIn, starterRefusalIn } from './sendAdmission'

const shown = { chaId: 'a', chatId: 'c' }

afterEach(() => {
    closePlainChat()
    selectedCharID.set(-1)
})

describe('U T33: the gate', () => {
    test('refuses the shown chat alone, and only while nothing is selected', () => {
        expect(sendRefusalIn(shown)).toBeNull()

        openPlainChat('a', 'c')

        expect(sendRefusalIn(shown)).toBe('plain')
        expect(newSendRefusalIn(shown)).toBe('plain')
        expect(starterRefusalIn(shown)).toBe('plain')
        expect(sendRefusalIn({ chaId: 'a', chatId: 'other' })).toBeNull()
        expect(sendRefusalIn({ chaId: 'b', chatId: 'c' })).toBeNull()
        expect(sendRefusalIn(null)).toBeNull()

        closePlainChat()
        expect(sendRefusalIn(shown)).toBeNull()
    })

    test('does not refuse once a character is selected', () => {
        openPlainChat('a', 'c')
        selectedCharID.set(0)
        expect(sendRefusalIn(shown)).toBeNull()
    })

    test('is not a dependency of an effect that calls it', () => {
        let runs = 0
        const stop = $effect.root(() => {
            $effect(() => {
                sendRefusalIn(shown)
                runs++
            })
        })
        flushSync()

        openPlainChat('a', 'c')
        flushSync()
        closePlainChat()
        flushSync()
        stop()

        expect(runs).toBe(1)
    })
})
