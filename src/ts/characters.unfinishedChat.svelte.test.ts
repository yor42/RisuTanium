// @vitest-environment jsdom

/**
 * `changeChar` over a chat that did not finish opening: the real `characters.ts`, the real alert queue and
 * `chatOpening.ts`. The mark is written as the literal key and the answer is given as the alert box gives it.
 *
 * Labels: R = regression reproducer, U = unit test of new behaviour, G = guard (passes before and after).
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, character, groupChat } from 'src/ts/storage/database.svelte'

//#region module mocks

const putBack = vi.hoisted(() => ({ commits: [] as Array<() => void> }))

vi.mock(import('src/ts/process/chatOrigin'), () => ({ isWriting: () => false }) as unknown as typeof import('src/ts/process/chatOrigin'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({ markIdentitySeen: vi.fn() }) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: false }) as unknown as typeof import('src/ts/platform'))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const selectedCharID = writable(-1)
    const selIdState = $state({ selId: -1 })
    selectedCharID.subscribe((v) => { selIdState.selId = v })
    return {
        DBState: state,
        selectedCharID,
        selIdState,
        alertStore: writable({ type: 'none', msg: '' }),
        hypaV3ModalOpen: writable(false),
        bookmarkListOpen: writable(false),
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(false),
        PlaygroundStore: writable(0),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({}),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    changeChatTo: vi.fn(),
    afterNextSaveCommit: (callback: () => void) => { putBack.commits.push(callback) },
    isSaveClean: () => true,
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(),
    getFileSrc: vi.fn(),
    requiresFullEncoderReload: { state: false },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState: live } = await import('src/ts/stores.svelte')
    return {
        getDatabase: vi.fn(() => live.db),
        setDatabase: vi.fn(),
        presetTemplate: { name: 'test-preset' },
        saveImage: vi.fn(),
        defaultSdDataFunc: vi.fn(() => ({})),
        getCharacterByIndex: vi.fn((index: number) => live.db.characters?.[index]),
        setCharacterByIndex: vi.fn((index: number, char: unknown) => { live.db.characters[index] = char as never }),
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
vi.mock(import('src/ts/media'), () => ({ getImageType: vi.fn() }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/process/inlayScreen'), () => ({ updateInlayScreen: vi.fn((cha: unknown) => cha) }) as unknown as typeof import('src/ts/process/inlayScreen'))
vi.mock(import('src/ts/parser/parser.svelte'), () => ({ parseMarkdownSafe: vi.fn(), hasher: vi.fn((s: string) => s) }) as unknown as typeof import('src/ts/parser/parser.svelte'))
vi.mock(import('src/ts/translator/translator'), () => ({ translateHTML: vi.fn() }) as unknown as typeof import('src/ts/translator/translator'))
vi.mock(import('src/ts/process/index.svelte'), () => ({ doingChat: writable(false) }) as unknown as typeof import('src/ts/process/index.svelte'))
vi.mock(import('src/ts/characterCards'), () => ({ importCharacter: vi.fn() }) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/pngChunk'), () => ({ PngChunk: class {} }) as unknown as typeof import('src/ts/pngChunk'))
vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({ readColdStorageItem: vi.fn() }) as unknown as typeof import('src/ts/process/coldstorage.svelte'))
vi.mock(import('src/ts/media/avatarThumb'), () => ({ getAvatarThumbSrc: vi.fn(), isThumbEligible: vi.fn(() => false) }) as unknown as typeof import('src/ts/media/avatarThumb'))
vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({ markCharacterForSave: vi.fn() }) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

//#endregion

import { DBState, alertStore, selectedCharID } from 'src/ts/stores.svelte'
import { changeChar, supersedeChangeChar } from 'src/ts/characters'
import { answerShownPrompt, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { askUnfinished } from 'src/ts/chatOpeningQuestion'
import { pendingChatQuestion, plainChatTarget, setPlainChatTarget } from 'src/ts/chatOpeningState.svelte'
import { baseKeepInline } from 'src/ts/process/memory/keepSet'
import { findChaIdHolders, resetRetainedForTest, retainOnLoad } from 'src/ts/process/coldRetained'
import { resetPutBackForTest, startCharacterPutBack } from 'src/ts/process/memory/characterPutBack'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import type { Residency } from 'src/ts/storage/store2/residency'

const KEY = 'risutanium.chat.opening'
const LONG_AGO = 1000

function person(chaId: string): character {
    return {
        type: 'character', name: chaId, chaId, chatPage: 0, image: '', firstMsgIndex: 0, creatorNotes: '',
        lastInteraction: LONG_AGO, desc: '', globalLore: [], newGenData: true,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: 'Chat 1', localLore: [] }],
    } as unknown as character
}

const mark = (...chaIds: string[]) => localStorage.setItem(KEY, JSON.stringify(chaIds.map((chaId) => ({ chaId, chatId: `${chaId}-chat` }))))
const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const shownType = () => get(alertStore).type
const slot = (index: number) => DBState.db.characters[index] as unknown as character & { scenario?: string }

async function answer(choice: '0' | '1' | '2'): Promise<void> {
    expect(answerShownPrompt(choice)).toBe(true)
    await drain()
}

beforeEach(() => {
    localStorage.clear()
    resetAlertPromptsForTests()
    selectedCharID.set(-1)
    setPlainChatTarget(null)
    alertStore.set({ type: 'none', msg: '' })
    DBState.db = {
        characters: [person('a'), person('b'), person('c')],
    } as unknown as Database
})

afterEach(async () => {
    supersedeChangeChar()
    await drain()
    resetAlertPromptsForTests()
    localStorage.clear()
    vi.restoreAllMocks()
})

describe('R: the question before a marked chat is selected', () => {
    test('nothing is changed or selected before the answer, and the question names its three choices', async () => {
        mark('a')

        const done = changeChar(0)
        await drain()

        expect(shownType()).toBe('select')
        expect(get(alertStore).msg).toBe("__DISPLAY__This chat didn't finish opening.||Open as plain text||Open normally||Cancel")
        expect(get(alertStore).cancelAnswer).toBe('2')
        expect(get(selectedCharID)).toBe(-1)
        expect(slot(0).lastInteraction).toBe(LONG_AGO)
        expect(slot(0).scenario).toBeUndefined()

        await answer('1')
        expect(await done).toBe('selected')
        expect(get(selectedCharID)).toBe(0)
        expect(slot(0).lastInteraction).toBeGreaterThan(LONG_AGO)
        expect(slot(0).scenario).toBe('')
    })

    test('Cancel, the answer Back gives, leaves the selection and the character as they were', async () => {
        mark('a')

        const done = changeChar(0)
        await drain()
        await answer('2')

        expect(await done).toBe('superseded')
        expect(get(selectedCharID)).toBe(-1)
        expect(slot(0).lastInteraction).toBe(LONG_AGO)
        expect(slot(0).scenario).toBeUndefined()
        expect(pendingChatQuestion()).toBeNull()
    })

    test('U: "Open as plain text" makes the chat the plain target with nothing selected', async () => {
        selectedCharID.set(1)
        mark('a')

        const done = changeChar(0)
        await drain()
        await answer('0')

        expect(await done).toBe('superseded')
        expect(plainChatTarget()).toEqual({ chaId: 'a', chatId: 'a-chat' })
        expect(get(selectedCharID)).toBe(-1)
        expect(slot(0).lastInteraction).toBe(LONG_AGO)
    })

    test("unfinished: 'open' selects without asking", async () => {
        mark('a')

        const done = changeChar(0, { unfinished: 'open' })

        expect(get(selectedCharID)).toBe(0)
        expect(shownType()).toBe('none')
        expect(await done).toBe('selected')
    })
})

describe('R: a newer open withdraws the question', () => {
    test('another pick: the question goes, only the newer open acts', async () => {
        mark('a')
        const first = changeChar(0)
        await drain()

        const second = changeChar(1)
        await drain()

        expect(await first).toBe('superseded')
        expect(await second).toBe('selected')
        expect(shownType()).toBe('none')
        expect(get(selectedCharID)).toBe(1)
    })

    test('a supersede withdraws a character question', async () => {
        mark('a')
        const first = changeChar(0)
        await drain()

        supersedeChangeChar()
        await drain()

        expect(await first).toBe('superseded')
        expect(shownType()).toBe('none')
        expect(get(selectedCharID)).toBe(-1)
    })

    test('a supersede leaves a question a chat switch asked on screen', async () => {
        let answered = ''
        const chatAsk = askUnfinished({ chaId: 'b', chatId: 'b-chat', askedBy: 'chat' }, (given) => { answered = given })
        await drain()

        supersedeChangeChar()
        await drain()

        expect(shownType()).toBe('select')
        await answer('1')
        await chatAsk
        expect(answered).toBe('normal')
    })

    test('a change of the selection withdraws it', async () => {
        mark('a')
        const first = changeChar(0)
        await drain()

        selectedCharID.set(2)
        await drain()

        expect(await first).toBe('superseded')
        expect(shownType()).toBe('none')
        expect(get(selectedCharID)).toBe(2)
    })

    test('a character removed meanwhile is not selected', async () => {
        mark('a')
        const first = changeChar(0)
        await drain()

        DBState.db.characters.splice(0, 1)
        await answer('1')

        expect(await first).toBe('gone')
        expect(get(selectedCharID)).toBe(-1)
    })

    test('U: a pick withdraws a question a chat switch asked, also a pick that selects nothing yet', async () => {
        mark('a')
        let answered = ''
        void askUnfinished({ chaId: 'b', chatId: 'b-chat', askedBy: 'chat' }, (given) => { answered = given })
        await drain()
        expect(shownType()).toBe('select')

        const pick = changeChar(0)
        await drain()

        expect(answered).toBe('cancel')
        expect(pendingChatQuestion()?.chaId).toBe('a')
        await answer('2')
        expect(await pick).toBe('superseded')
    })

    test('an answer given just before a supersede does not select', async () => {
        mark('a')
        const first = changeChar(0)
        await drain()

        expect(answerShownPrompt('1')).toBe(true)
        supersedeChangeChar()

        expect(await first).toBe('superseded')
        expect(get(selectedCharID)).toBe(-1)
    })

    test('a second marked pick shows its own question, which outlives the first one and keeps its character', async () => {
        mark('a', 'b')
        const first = changeChar(0)
        await drain()

        const second = changeChar(1)
        await drain()
        expect(await first).toBe('superseded')

        expect(shownType()).toBe('select')
        expect([...baseKeepInline()]).toEqual(['b'])

        const third = changeChar(2)
        await drain()

        expect(await second).toBe('superseded')
        expect(await third).toBe('selected')
        expect(shownType()).toBe('none')
        expect(get(selectedCharID)).toBe(2)
    })

    test('U: the question keeps a group and its members, and lets them go once answered', async () => {
        const group = { ...person('g'), type: 'group', characters: ['b', 'c'] } as unknown as groupChat
        DBState.db.characters.push(group as unknown as character)
        mark('g')

        const done = changeChar(3)
        await drain()
        expect([...baseKeepInline()].sort()).toEqual(['b', 'c', 'g'])

        await answer('2')
        await done
        expect([...baseKeepInline()]).toEqual([])
    })
})

describe('G: unmarked chats are selected at once', () => {
    test('in the same synchronous stretch', async () => {
        const done = changeChar(1)

        expect(get(selectedCharID)).toBe(1)
        expect(shownType()).toBe('none')
        expect(await done).toBe('selected')
    })

    test('tapping the chat already on screen does not ask, with its entry still there', async () => {
        selectedCharID.set(0)
        mark('a')

        const done = changeChar(0)

        expect(shownType()).toBe('none')
        expect(await done).toBe('selected')
    })

    test('an archived chat still loading on the selected character does not ask either', async () => {
        selectedCharID.set(0)
        slot(0).chats[0].message = [{ role: 'char', data: ' COLDSTORAGE_HEADER unit', time: 1 } as never]
        mark('a')

        await changeChar(0)

        expect(shownType()).toBe('none')
    })

    test.each([
        ['not JSON', 'oops{'],
        ['not a list', JSON.stringify({ chaId: 'a', chatId: 'a-chat' })],
        ['wrong types', JSON.stringify([{ chaId: 1, chatId: true }, null, 'a'])],
    ])('a stored value that is %s opens the chat, and a read writes nothing', async (_name, stored) => {
        localStorage.setItem(KEY, stored)
        const writes = vi.spyOn(Storage.prototype, 'setItem')

        expect(await changeChar(0)).toBe('selected')

        expect(shownType()).toBe('none')
        expect(writes).not.toHaveBeenCalled()
        expect(localStorage.getItem(KEY)).toBe(stored)
    })

    test('storage that throws opens the chat without an exception', async () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })

        expect(await changeChar(0)).toBe('selected')

        expect(shownType()).toBe('none')
    })
})

describe('U T39: the real put-back runs while the real question of `changeChar` is up', () => {
    /** What the put-back asks of a residency: every loaded character is clean and its stub is its identity. */
    const residency = {
        flush: () => {},
        verdict: () => 'clean',
        stubFor: (full: character | groupChat) => ({ chaId: full.chaId, name: full.name, type: full.type, coldstorage: `u-${full.chaId}`, chats: [], chatPage: 0 }),
    } as unknown as Residency

    let stop: (() => void) | null = null
    const isStub = (chaId: string): boolean => typeof (DBState.db.characters[findChaIdHolders(chaId)[0]] as { coldstorage?: unknown }).coldstorage === 'string'

    function loaded(...chaIds: string[]): void {
        for (const chaId of chaIds) {
            const index = findChaIdHolders(chaId)[0]
            retainOnLoad(DBState.db.characters[index], chaId, `u-${chaId}`)
        }
    }

    function commit(): void {
        for (const callback of putBack.commits.splice(0)) {
            callback()
        }
    }

    function quiet(): void {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
        document.dispatchEvent(new Event('visibilitychange'))
        vi.advanceTimersByTime(0)
    }

    beforeEach(() => {
        putBack.commits.length = 0
        resetRetainedForTest()
        resetPutBackForTest()
        resetBusyActionsForTest()
        resetResidencyForTest()
        registerResidency(residency)
        // The put-back leaves at once on a tree older than version 5.
        DBState.db.formatversion = 5
    })

    afterEach(() => {
        stop?.()
        stop = null
        resetResidencyForTest()
        Reflect.deleteProperty(document, 'visibilityState')
        vi.useRealTimers()
    })

    const triggers: Array<[string, () => void]> = [
        ['a commit', () => { commit(); commit() }],
        ['the quiet trigger', () => { commit(); quiet(); commit(); quiet() }],
    ]

    describe.each(triggers)('run by %s', (_name, run) => {
        test.each([['1'], ['0']] as const)('the character stays loaded and answer %s opens its chat', async (choice) => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
            vi.stubGlobal('requestIdleCallback', undefined)
            mark('a')
            stop = startCharacterPutBack()
            loaded('a')
            selectedCharID.set(0)
            selectedCharID.set(1)
            selectedCharID.set(2)
            selectedCharID.set(-1)
            const pending = changeChar(0)
            await vi.advanceTimersByTimeAsync(0)
            expect(pendingChatQuestion()?.chaId).toBe('a')

            run()
            expect(isStub('a')).toBe(false)

            expect(answerShownPrompt(choice)).toBe(true)
            await vi.advanceTimersByTimeAsync(0)
            await pending
            if (choice === '1') {
                expect(get(selectedCharID)).toBe(0)
            } else {
                expect(get(selectedCharID)).toBe(-1)
                expect(plainChatTarget()).toEqual({ chaId: 'a', chatId: 'a-chat' })
            }
        })
    })

    test('a member of the group that is asked about stays loaded', async () => {
        const group = { ...person('g'), type: 'group', characters: ['b'], characterActive: [true], characterTalks: [1] } as unknown as groupChat
        DBState.db = { formatversion: 5, characters: [group, person('b'), person('c')] } as unknown as Database
        mark('g')
        stop = startCharacterPutBack()
        loaded('g', 'b')
        selectedCharID.set(1)
        selectedCharID.set(2)
        selectedCharID.set(-1)
        const pending = changeChar(0)
        await drain()
        expect(pendingChatQuestion()?.chaId).toBe('g')

        commit()
        commit()

        expect(isStub('b')).toBe(false)
        expect(isStub('g')).toBe(false)
        expect(answerShownPrompt('1')).toBe(true)
        await drain()
        await pending
        expect(get(selectedCharID)).toBe(0)
    })
})
