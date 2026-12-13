/**
 * New Chat and Duplicate, through the real `createNewChat` and `duplicateChat`, against the registered effects of the
 * selected character: each puts one new chat object on top of the list, so exactly one family is built, and every chat
 * the insertion moved down keeps its own family and stays tracked.
 *
 * Mocks replace only modules off the path under test (the sets of `characters.newChatIdentity.svelte.test.ts` and
 * `chatListEdits.dirtyTracking.svelte.test.ts`). `characters.ts`, `chatListEdits.ts`, `dbChangeEffects.svelte.ts`,
 * `deepRead.ts` and `characterSaveMarks.ts` are never mocked.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import type { toSaveType } from '../risuSave'

//#region module mocks

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const selectedCharID = writable(-1)
    const selIdState = $state({ selId: -1 })
    selectedCharID.subscribe((v) => { selIdState.selId = v })
    return {
        DBState: state,
        selectedCharID,
        selIdState,
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { DBState, selIdState } = await import('src/ts/stores.svelte')
    return {
        AppendableBuffer: class {},
        changeChatTo: (i: number) => { DBState.db.characters[selIdState.selId].chatPage = i },
        checkCharOrder: vi.fn(),
        createChatCopyName: (name: string, type: string) => `${name} (${type})`,
        downloadFile: vi.fn(),
        getFileSrc: vi.fn(),
        requiresFullEncoderReload: { state: false },
        forageStorage: {
            keys: vi.fn(async () => []),
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
        },
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertAddCharacter: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState: liveDBState } = await import('src/ts/stores.svelte')
    return {
        getDatabase: vi.fn(() => liveDBState.db),
        setDatabase: vi.fn((db: Database) => { liveDBState.db = db }),
        presetTemplate: { name: 'test-preset' },
        saveImage: vi.fn(),
        defaultSdDataFunc: vi.fn(() => ({})),
        getCharacterByIndex: vi.fn((index: number) => liveDBState.db.characters?.[index]),
        setCharacterByIndex: vi.fn((index: number, char: unknown) => {
            liveDBState.db.characters[index] = char as never
        }),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    findCharacterbyId: vi.fn(),
    findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/media'), () => ({
    getImageType: vi.fn(),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn(),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    parseMarkdownSafe: vi.fn(),
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    importCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/pngChunk'), () => ({
    PngChunk: class {},
}) as unknown as typeof import('src/ts/pngChunk'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    readColdStorageItem: vi.fn(),
    getColdStorageItem: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

//#endregion

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from '../characterSaveMarks'
import { createNewChat } from '../../characters'
import { duplicateChat } from '../../chatShell/chatListEdits'
import type { character } from '../database.svelte'

type Obj = Record<string, any>
type Run = { kind: string, index?: number }

function makeMessage(seed: string): Obj {
    return { role: 'char', data: `data-${seed}`, time: 1 }
}

function makeChat(id: string, messageCount: number): Obj {
    const message: Obj[] = []
    for (let i = 0; i < messageCount; i++) {
        message.push(makeMessage(`${id}-${i}`))
    }
    return { id, message, note: '', name: id, localLore: [], fmIndex: -1, alt: [{ m: makeMessage(`alt-${id}`), p: null, a: 1 }] }
}

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

let cleanup: (() => void) | undefined
let log: Run[] = []
let marks: boolean[] = []
const tracker = makeTracker()

function chatsOf(): Obj[] {
    return (DBState.db.characters[0] as unknown as Obj).chats
}

function count(kind: string): number {
    return log.filter((run) => run.kind === kind).length
}

beforeEach(() => {
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: vi.fn() })
    DBState.db = {
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characters: [{
            type: 'character',
            chaId: 'A',
            name: 'A',
            image: '',
            chatPage: 2,
            chats: [makeChat('c0', 2), makeChat('c1', 2), makeChat('c2', 3), makeChat('c3', 2), makeChat('c4', 2)],
        }],
    } as unknown as Database
    selectedCharID.set(0)
    log = []
    marks = []
    cleanup = $effect.root(() => {
        registerDbChangeEffects({
            tracker,
            markChanged: (markDirty) => { marks.push(markDirty) },
            onPartitionRun: (kind, index) => { log.push({ kind, index }) },
        })
    })
    flushSync()
    log = []
    marks = []
})

afterEach(() => {
    cleanup?.()
    cleanup = undefined
    selectedCharID.set(-1)
})

function editRuns(chat: Obj): number {
    log = []
    marks = []
    chat.message[0].data += '!'
    flushSync()
    return count('message')
}

describe('chats put on top of the list by the real producers', () => {
    // Regression reproducer: New Chat rebuilt the family of every chat in the list.
    test('createNewChat builds exactly one family, and the chat it pushed down is tracked once', () => {
        const owner = DBState.db.characters[0] as unknown as character
        const moved = chatsOf()[2]
        expect(createNewChat(owner)).toBe(0)
        flushSync()

        expect(count('chatFields')).toBe(1)
        expect(marks).toContain(true)
        expect(chatsOf()[3]).toBe(moved)
        expect(editRuns(chatsOf()[3])).toBe(1)
        expect(marks).toContain(true)
    })

    // Regression reproducer: Duplicate rebuilt the family of every chat in the list.
    test('duplicateChat builds exactly one family; the copy and the original run once each', () => {
        const original = chatsOf()[2]
        expect(duplicateChat('A', original as never)).toBe(true)
        flushSync()

        expect(count('chatFields')).toBe(1)
        expect(marks).toContain(true)
        expect(chatsOf()[3]).toBe(original)
        expect(editRuns(chatsOf()[0])).toBe(1)
        expect(editRuns(original)).toBe(1)
        expect(marks).toContain(true)
    })
})
