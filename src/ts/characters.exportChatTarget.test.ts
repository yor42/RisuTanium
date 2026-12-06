// @vitest-environment jsdom
/**
 * `exportChat(chat)` exports the chat it was given, under the name and folders of the character that owned it at
 * the click, however the chat list or the selection change while the export dialog is open.
 *
 * Test kinds: the first row is a regression reproducer (fails while the owner is read after the dialogs: wrong file
 * name and folders); the removed-chat and replaced-owner rows are compatibility guards for the `includes` checks.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'

//#region module mocks

const downloads: { name: string, data: Buffer }[] = []
const dialog = vi.hoisted(() => ({
  pending: null as null | ((value: string) => void),
  calls: 0,
}))

vi.mock(import('./storage/database.svelte'), () =>
  ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => ({}),
    getCurrentChat: () => ({}),
    getDatabase: () => ({}),
  } as typeof import('./storage/database.svelte'))
)

vi.mock(import('./globalApi.svelte'), () =>
  ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
    downloadFile: async (name: string, data: Buffer) => { downloads.push({ name, data }); return true },
  } as unknown as typeof import('./globalApi.svelte'))
)

vi.mock(import('./stores.svelte'), () =>
  ({
    DBState: { db: { characters: [], globalChatVariables: {}, templateDefaultVariables: '' } },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('./stores.svelte'))
)

vi.mock(import('./alert'), () =>
  ({
    alertSelect: () => {
      dialog.calls++
      return new Promise<string>((resolve) => { dialog.pending = resolve })
    },
    alertWait: () => {},
    alertError: (e: unknown) => { throw e },
    alertNormal: () => {},
  } as unknown as typeof import('./alert'))
)

vi.mock(import('./util'), async (importOriginal) => ({
  ...(await importOriginal()),
  findCharacterbyId: () => ({ name: 'member' } as ReturnType<typeof import('./util').findCharacterbyId>),
  getUserName: () => 'User',
}))

vi.mock(import('./translator/translator'), () =>
  ({
    translateHTML: async (v: string) => v,
  } as unknown as typeof import('./translator/translator'))
)

vi.mock(import('./process/index.svelte'), () => ({ doingChat: writable(false) } as unknown as typeof import('./process/index.svelte')))
vi.mock(import('./characterCards'), () => ({} as unknown as typeof import('./characterCards')))
vi.mock(import('./pngChunk'), () => ({} as unknown as typeof import('./pngChunk')))
vi.mock(import('./process/inlayScreen'), () => ({} as unknown as typeof import('./process/inlayScreen')))
vi.mock(import('./process/coldCharacterRestore'), () => ({} as unknown as typeof import('./process/coldCharacterRestore')))
vi.mock(import('./media/avatarThumb'), () => ({} as unknown as typeof import('./media/avatarThumb')))
vi.mock(import('./storage/characterSaveMarks'), () => ({} as unknown as typeof import('./storage/characterSaveMarks')))
vi.mock(import('./process/chatOrigin'), () => ({} as unknown as typeof import('./process/chatOrigin')))
vi.mock(import('./process/memory/busyActions'), () => ({} as unknown as typeof import('./process/memory/busyActions')))
vi.mock(import('./process/files/inlayCleanup'), () => ({} as unknown as typeof import('./process/files/inlayCleanup')))
vi.mock(import('./media'), () => ({} as unknown as typeof import('./media')))

//#endregion

import { exportChat } from './characters'
import { DBState, selectedCharID } from './stores.svelte'

type Slot = (typeof DBState.db.characters)[number]
type ChatOf = Slot['chats'][number]

const makeChat = (id: string, folderId?: string): ChatOf =>
  ({ id, name: id, fmIndex: -1, folderId, message: [{ role: 'user', data: id }] } as unknown as ChatOf)

const makeOwner = (name: string, chats: ChatOf[], folders: { id: string, name: string }[]): Slot =>
  ({ type: 'character', name, chaId: name, firstMessage: '', chatPage: 0, chats, chatFolders: folders, defaultVariables: '' } as unknown as Slot)

let alpha: Slot
let beta: Slot
let clicked: ChatOf
let neighbour: ChatOf

beforeEach(() => {
  downloads.length = 0
  dialog.pending = null
  dialog.calls = 0
  clicked = makeChat('clicked', 'f-alpha')
  neighbour = makeChat('neighbour')
  alpha = makeOwner('Alpha', [clicked, neighbour], [{ id: 'f-alpha', name: 'Alpha folder' }])
  beta = makeOwner('Beta', [makeChat('beta-chat')], [{ id: 'f-alpha', name: 'Beta folder' }])
  DBState.db.characters = [alpha, beta]
  selectedCharID.set(0)
})

const exported = () => JSON.parse(downloads[0].data.toString('utf-8')) as { data: { id: string }, folders: { name: string }[] }

describe('exportChat target', () => {
  it('a chat inserted and a character switch while the dialog is open: the file holds the clicked chat under its owner', async () => {
    const done = exportChat(clicked)
    await Promise.resolve()
    expect(dialog.calls).toBe(1)

    alpha.chats.unshift(makeChat('inserted'))
    selectedCharID.set(1)
    dialog.pending?.('0')
    await done

    expect(downloads).toHaveLength(1)
    expect(downloads[0].name.startsWith('Alpha_')).toBe(true)
    expect(exported().data.id).toBe('clicked')
    expect(exported().folders.map((f) => f.name)).toEqual(['Alpha folder'])
  })

  it('guard: a chat removed before the call exports nothing and opens no dialog', async () => {
    alpha.chats.splice(0, 1)

    await exportChat(clicked)

    expect(dialog.calls).toBe(0)
    expect(downloads).toHaveLength(0)
  })

  it('guard: a chat removed while the dialog is open exports nothing', async () => {
    const done = exportChat(clicked)
    await Promise.resolve()

    alpha.chats.splice(0, 1)
    dialog.pending?.('0')
    await done

    expect(downloads).toHaveLength(0)
  })

  it('guard: the owner replaced while the dialog is open exports nothing', async () => {
    const done = exportChat(clicked)
    await Promise.resolve()

    DBState.db.characters[0] = makeOwner('Alpha', [], [])
    dialog.pending?.('0')
    await done

    expect(downloads).toHaveLength(0)
  })
})
