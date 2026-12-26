/**
 * `preLoadChat` for a chat that is shown without its character selected: the real reader and the real writer
 * (`setColdStorageItem`) over a stand-in page byte store.
 *
 * Labels: U = unit test of new behaviour, G = guard.
 */
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    units: new Map<string, Uint8Array>(),
    hold: null as null | Promise<void>,
    failRead: false,
}))

vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { createForageBackedStore } = await import('src/ts/storage/tests/forageBackedStore')
    const store = createForageBackedStore({
        getItem: async (key) => {
            if (h.hold) {
                await h.hold
            }
            if (h.failRead) {
                throw new Error('read failed')
            }
            return h.units.get(key) ?? null
        },
        setItem: async (key, value) => { h.units.set(key, value) },
        keys: async () => Array.from(h.units.keys()),
        removeItem: async (key) => { h.units.delete(key) },
    })
    return { getAppStore: async () => store } as unknown as typeof import('src/ts/storage/store/appStore')
})
vi.mock(import('src/ts/stores.svelte'), () => ({ DBState: { db: {} }, selectedCharID: writable(-1) }) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/process/index.svelte'), () => ({ doingChat: writable(false) }) as unknown as typeof import('src/ts/process/index.svelte'))
vi.mock(import('src/ts/alert'), () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertWait: vi.fn(), alertClear: vi.fn(), waitAlert: vi.fn(async () => {}) }) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({ markCharacterForSave: vi.fn() }) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

import { preLoadChat, setColdStorageItem } from '../coldstorage.svelte'
import { coldStorageHeader } from '../coldstorageData'
import { markCharacterForSave } from 'src/ts/storage/characterSaveMarks'
import { DBState } from 'src/ts/stores.svelte'
import type { Chat, Database } from 'src/ts/storage/database.svelte'

const UNIT = 'plain-unit'

function chat(data: string, extra: Record<string, unknown> = {}): Chat {
    return { id: 'c', message: [{ role: 'char', data }], note: '', name: '', localLore: [], lastDate: 1, ...extra } as unknown as Chat
}

const pointer = () => chat(coldStorageHeader + UNIT)

function install(chats: Chat[], extra: Record<string, unknown> = {}): void {
    DBState.db = { characters: [{ chaId: 'a', name: 'a', type: 'character', chatPage: 0, chats, ...extra }] } as unknown as Database
}

const owner = () => DBState.db.characters[0]

/** Holds the next read, changes the database while it is in flight, then lets it finish. */
async function readingWhile(change: () => void): Promise<string> {
    let release: () => void = () => {}
    h.hold = new Promise<void>((resolve) => { release = resolve })
    const result = preLoadChat(0, 0, { unselected: true })
    change()
    release()
    return result
}

beforeEach(async () => {
    h.units.clear()
    h.hold = null
    h.failRead = false
    vi.mocked(markCharacterForSave).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await setColdStorageItem(UNIT, { message: [{ role: 'user', data: 'kept one' }, { role: 'char', data: 'kept two' }], localLore: [] })
    install([pointer()])
})

describe('U T24: an archived chat of a character that is not selected', () => {
    test('is restored, marked for save and dated', async () => {
        expect(await preLoadChat(0, 0, { unselected: true })).toBe('ok')

        expect(owner().chats[0].message.map((m) => m.data)).toEqual(['kept one', 'kept two'])
        expect(owner().chats[0].lastDate).not.toBe(1)
        expect(markCharacterForSave).toHaveBeenCalledWith('a', owner().chats[0])
    })

    test('G: without the option it is refused and nothing changes', async () => {
        expect(await preLoadChat(0, 0)).toBe('none')
        expect(owner().chats[0].message[0].data).toBe(coldStorageHeader + UNIT)
        expect(markCharacterForSave).not.toHaveBeenCalled()
    })

    test('lands on the live chat of that id when the object was replaced during the read', async () => {
        const result = await readingWhile(() => { install([pointer()]) })
        expect(result).toBe('ok')
        expect(owner().chats[0].message.map((m) => m.data)).toEqual(['kept one', 'kept two'])
    })

    const refused: Array<[string, () => void]> = [
        ['the character is gone', () => { DBState.db.characters.splice(0, 1) }],
        ['the character is an archived placeholder', () => { install([pointer()], { coldstorage: 'u' }) }],
        ['the chat is gone', () => { install([chat('other', { id: 'other' })]) }],
        ['the chat no longer holds the pointer', () => { install([chat('typed meanwhile')]) }],
    ]

    test.each(refused)('changes nothing when %s', async (_name, change) => {
        let after = ''
        const result = await readingWhile(() => { change(); after = JSON.stringify(DBState.db) })

        expect(result).toBe('none')
        expect(JSON.stringify(DBState.db)).toBe(after)
        expect(markCharacterForSave).not.toHaveBeenCalled()
    })

    test('a failed read changes nothing and is reported', async () => {
        h.failRead = true
        const result = await preLoadChat(0, 0, { unselected: true })
        expect(result).not.toBe('ok')
        expect(result).not.toBe('none')
        expect(owner().chats[0].message[0].data).toBe(coldStorageHeader + UNIT)
        expect(markCharacterForSave).not.toHaveBeenCalled()
    })
})
