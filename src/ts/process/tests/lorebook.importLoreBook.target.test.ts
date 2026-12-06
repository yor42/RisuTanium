// @vitest-environment happy-dom

/**
 * `importLoreBook` writes to the chat or character that was selected when the import began, not to whatever the
 * indices name when the file chooser closes. Runs the REAL `importLoreBook` over the REAL `selectSingleFile`; the
 * chooser is played by `util.domPickerHarness.ts`.
 *
 * Test kinds: the local unshift row is a regression reproducer (fails while the write goes by chat index); the
 * global character-switch row passes before and after (the character index was already captured at entry) and
 * pins it; the delete and removed-character rows are regression reproducers for the `includes` checks (the base writes into the deleted chat or removed character).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installDomPicker, settledWithin, type DomPicker } from '../../util.domPickerHarness'

type Lore = { key: string }
type Chat = { name: string, localLore: Lore[] }
type Owner = { name: string, chatPage: number, globalLore: Lore[], chats: Chat[] }

const h = vi.hoisted(() => ({
    db: { characters: [] as unknown[], allowAllExtentionFiles: false },
    error: vi.fn(),
    selected: null as unknown as { set: (value: number) => void },
}))

vi.mock('../../stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    const selectedCharID = store(0)
    h.selected = selectedCharID
    return { DBState: { db: h.db }, selectedCharID }
})
vi.mock('../../storage/database.svelte', () => ({
    getDatabase: () => h.db,
}))
vi.mock('../../alert', () => ({ alertError: h.error, alertNormal: vi.fn() }))
vi.mock('../../../lang', () => ({ language: { errors: { noData: 'NO_DATA' } } }))
vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(), getCharImage: vi.fn() }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({})) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))
vi.mock('../../parser/chatVar.svelte', () => ({ getChatVar: vi.fn(), setChatVar: vi.fn() }))
vi.mock('../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../tokenizer', () => ({ tokenize: vi.fn() }))
vi.mock('../modules', () => ({ getModuleLorebooks: vi.fn(() => []) }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../memory/busyActions', () => ({ beginBusy: vi.fn() }))

import { importLoreBook } from '../lorebook.svelte'

let picker: DomPicker
let owner: Owner
let other: Owner

const book = () => new File([JSON.stringify({ type: 'risu', data: [{ key: 'new' }] })], 'l.json')

beforeEach(() => {
    picker = installDomPicker()
    h.error.mockClear()
    owner = { name: 'owner', chatPage: 0, globalLore: [{ key: 'kept' }], chats: [{ name: 'clicked', localLore: [] }, { name: 'second', localLore: [] }] }
    other = { name: 'other', chatPage: 0, globalLore: [{ key: 'other-kept' }], chats: [{ name: 'o1', localLore: [] }] }
    h.db.characters = [owner, other]
    h.selected.set(0)
})

afterEach(() => {
    picker.restore()
})

describe('importLoreBook target', () => {
    test('local import: a chat inserted while the chooser is open does not change which chat receives the entries', async () => {
        const clicked = owner.chats[0]
        const pending = importLoreBook('local')

        const inserted: Chat = { name: 'inserted', localLore: [] }
        owner.chats.unshift(inserted)
        picker.pick([book()])

        expect((await settledWithin(pending)).pending).toBe(false)
        expect(clicked.localLore).toEqual([{ key: 'new' }])
        expect(inserted.localLore).toEqual([])
        expect(owner.chats[2].localLore).toEqual([])
    })

    test('global import: a character switch while the chooser is open lands on the original character', async () => {
        const pending = importLoreBook('global')

        h.selected.set(1)
        picker.pick([book()])

        expect((await settledWithin(pending)).pending).toBe(false)
        expect(owner.globalLore).toEqual([{ key: 'kept' }, { key: 'new' }])
        expect(other.globalLore).toEqual([{ key: 'other-kept' }])
    })

    test('reproducer: a chat deleted while the chooser is open is not written and nothing throws', async () => {
        const clicked = owner.chats[0]
        const pending = importLoreBook('local')

        owner.chats.splice(0, 1)
        picker.pick([book()])

        expect((await settledWithin(pending)).pending).toBe(false)
        expect(clicked.localLore).toEqual([])
        expect(owner.chats[0].localLore).toEqual([])
        expect(h.error).not.toHaveBeenCalled()
    })

    test('reproducer: a character removed while the chooser is open is not written', async () => {
        const pending = importLoreBook('global')

        h.db.characters = [other]
        picker.pick([book()])

        expect((await settledWithin(pending)).pending).toBe(false)
        expect(owner.globalLore).toEqual([{ key: 'kept' }])
        expect(other.globalLore).toEqual([{ key: 'other-kept' }])
    })
})
