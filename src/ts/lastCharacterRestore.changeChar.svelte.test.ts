// @vitest-environment jsdom

/**
 * The restore with the real pick path: `startLastCharacterRestore` with its production sources over the
 * real `changeChar` (through `changeCharOrAlert`), `restoreColdCharacter`, `utilityGate`, `studioOpen` and
 * `homeView`. The unit read of an archived character is a deferred promise the test settles, so a surface
 * can open while the restore waits. A surface that opens is not a `changeChar`; what keeps the late
 * selection from landing over it is the watcher's `supersedeChangeChar`, and the assertion is that the
 * selection stays at Home (-1), which is exactly what keeps the Home or Utility branch on screen.
 *
 * The library case drives the real `openHomeLibrary`: `homeView` is rune state, so the watcher hears it
 * through a microtask flush, which runs before the later task that completes the unit read.
 *
 * The last group reads what the recorder keeps with the real sources: the events that count as use, the leave rule
 * through `startSaveOnHide`, and the archive placeholder the archiver leaves in a chat.
 *
 * Fixtures are built like the real producer: the stub comes from `buildColdStub(full, key, [])` and the unit
 * value is `{ character: coldUnitCharacter(full) }`.
 */

import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, character } from 'src/ts/storage/database.svelte'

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
    const selection = $state({ selId: -1 })
    // The selection store can drop its subscribers, so a recorder armed by an earlier test cannot answer a later
    // test's selection; its `set` keeps the reactive mirror (`selIdState`) current.
    const subscribers = new Set<(next: number) => void>()
    const permanent = new Set<(next: number) => void>()
    let sealed = false
    let selected = -1
    const selectedCharID = {
        subscribe(run: (next: number) => void): () => void {
            subscribers.add(run)
            run(selected)
            return () => { subscribers.delete(run) }
        },
        set(next: number): void {
            selected = next
            selection.selId = next
            for (const run of [...subscribers]) {
                run(next)
            }
        },
        update(change: (current: number) => number): void {
            selectedCharID.set(change(selected))
        },
        /** The first call keeps the subscribers the app's own modules added at load; later calls drop the rest. */
        dropSubscribers(): void {
            if (!sealed) {
                sealed = true
                for (const run of subscribers) {
                    permanent.add(run)
                }
                return
            }
            for (const run of [...subscribers]) {
                if (!permanent.has(run)) {
                    subscribers.delete(run)
                }
            }
        },
    }
    return {
        DBState: state,
        selIdState: selection,
        selectedCharID,
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(false),
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        DynamicGUI: writable(false),
        sideBarStore: writable(false),
        ShowRealmFrameStore: writable(''),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        PlaygroundStore: writable(0),
        CustomGUISettingMenuStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    changeChatTo: vi.fn(),
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(),
    getFileSrc: vi.fn(),
    requiresFullEncoderReload: { state: false },
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    afterNextSaveCommit: vi.fn(),
    isSaveClean: () => false,
    hasUnsavedSaveMarks: () => false,
    requestNetSweep: vi.fn(),
    requestSaveNow: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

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
    updateInlayScreen: vi.fn((cha: unknown) => cha),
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

const readSpy = vi.hoisted(() => vi.fn())

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    readColdStorageItem: readSpy,
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({
    markCharacterForSave: vi.fn(),
}) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

vi.mock(import('src/ts/chatShell/shellSwitch.svelte'), () => ({
    shellEligible: () => false,
}) as unknown as typeof import('src/ts/chatShell/shellSwitch.svelte'))

vi.mock(import('src/ts/caughtErrors'), () => ({
    recordCaughtError: vi.fn(),
}) as unknown as typeof import('src/ts/caughtErrors'))

//#endregion

import { flushSync } from 'svelte'
import { DBState, selectedCharID, settingsOpen, OpenRealmStore, PlaygroundStore, CustomGUISettingMenuStore, botMakerMode } from 'src/ts/stores.svelte'
import { alertError, alertSelect } from 'src/ts/alert'
import { coldUnitCharacter } from 'src/ts/process/coldCharacter'
import { buildColdStub } from 'src/ts/process/tests/coldStubFixture'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { resetChatOnScreenForTests } from 'src/ts/process/chatOnScreen.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { charGridOpen } from 'src/ts/charGridOpen'
import { utilityOpen } from 'src/lib/Utility/utilityGate'
import { homeView, openHomeLibrary, showHomeLanding } from 'src/lib/UI/Home/homeView.svelte'
import { LAST_CHARACTER_KEY, writeLastChaId } from './lastCharacterMemory'
import { startLastCharacterRestore } from './lastCharacterRestore'
import { coldStorageHeader } from './process/coldstorageData'
import { flushPageBeforeLeaving, startSaveOnHide } from './process/saveOnHide'

//#region fixtures

const LONG_AGO = 1000

/** A full character as the unit holds it: `scenario` is omitted, so `characterFormatUpdate` has something to fill. */
function fullCharacter(chaId: string, extra: Record<string, unknown> = {}): character {
    return {
        type: 'character',
        name: `${chaId} name`,
        image: `${chaId}.png`,
        chaId,
        chatPage: 0,
        firstMsgIndex: 0,
        creatorNotes: '',
        lastInteraction: LONG_AGO,
        desc: `${chaId} description`,
        globalLore: [],
        newGenData: true,
        chats: [{ id: `${chaId}-chat`, message: [{ role: 'user', data: 'Hi', time: 1 }], note: '', name: 'Chat 1', localLore: [] }],
        ...extra,
    } as unknown as character
}

const slot = (index: number): character => DBState.db.characters[index] as unknown as character

/** Slot 0 is warm, slot 1 an archived character. */
let alphaFull: character

function installArchive(): void {
    alphaFull = fullCharacter('alpha')
    DBState.db = {
        didFirstSetup: true,
        characters: [
            fullCharacter('zero', { scenario: '' }),
            buildColdStub(alphaFull, 'unit-alpha', []),
        ],
    } as unknown as Database
}

interface PendingRead {
    resolve: (result: unknown) => void
    settled: boolean
}

let reads: PendingRead[] = []

function holdReads(): void {
    reads = []
    readSpy.mockImplementation(() => new Promise((resolve) => {
        reads.push({ resolve, settled: false })
    }))
}

function drain(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0))
}

/** Settles the pending unit read with the producer's value and lets everything that follows run. */
async function landAlpha(): Promise<void> {
    const read = reads.find((candidate) => !candidate.settled)
    expect(read, 'the unit read is pending').toBeDefined()
    read!.settled = true
    read!.resolve({ status: 'ok', value: { character: coldUnitCharacter(alphaFull) } })
    await drain()
}

const remembered = (): string | null => localStorage.getItem(LAST_CHARACTER_KEY)

/** The element the message list of an open chat has; without one no chat counts as opened. */
function showMessageList(): HTMLElement {
    const list = document.createElement('div')
    list.setAttribute('data-part', 'chat-messages')
    document.body.appendChild(list)
    return list
}

/** Long enough for two of the recorder's checks. */
const checks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1150))

function setVisibility(state: DocumentVisibilityState): void {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
}

function resetSurfaces(): void {
    settingsOpen.set(false)
    studioOpen.set(false)
    charGridOpen.set(false)
    utilityOpen.set(false)
    OpenRealmStore.set(false)
    PlaygroundStore.set(0)
    CustomGUISettingMenuStore.set(false)
    botMakerMode.set(false)
    selectedCharID.set(-1)
    showHomeLanding()
    homeView.libraryEngaged = false
    flushSync()
}

beforeEach(() => {
    ;(selectedCharID as unknown as { dropSubscribers(): void }).dropSubscribers()
    readSpy.mockReset()
    vi.mocked(alertError).mockClear()
    resetRetainedForTest()
    resetChatOnScreenForTests()
    localStorage.clear()
    resetSurfaces()
    installArchive()
    holdReads()
})

afterEach(() => {
    resetSurfaces()
    document.body.replaceChildren()
    delete (document as { visibilityState?: unknown }).visibilityState
    resetRetainedForTest()
    resetChatOnScreenForTests()
    localStorage.clear()
})

//#endregion

describe('the restore of an archived last character, through the real changeChar', () => {
    test('I1: with no surface opened, the archived character is restored and selected, keeping its last interaction', async () => {
        writeLastChaId('alpha')
        const end = startLastCharacterRestore()
        await drain()

        expect(get(selectedCharID)).toBe(-1)
        await landAlpha()

        expect(await end).toBe('selected')
        expect(get(selectedCharID)).toBe(1)
        expect(slot(1).coldstorage).toBeUndefined()
        expect(slot(1).lastInteraction).toBe(LONG_AGO)
        expect(alertError).not.toHaveBeenCalled()
        expect(remembered()).toBeNull()

        showMessageList()
        document.dispatchEvent(new Event('pointerdown', { bubbles: true }))

        expect(remembered()).toBe('{"chaId":"alpha"}')
    })

    test('I1: a warm last character is selected before the first render, with nothing pending', async () => {
        writeLastChaId('zero')
        const end = startLastCharacterRestore()

        expect(get(selectedCharID)).toBe(0)
        expect(await end).toBe('selected')
        expect(readSpy).not.toHaveBeenCalled()
    })

    const surfaces: Array<[string, () => void]> = [
        ['Settings', () => settingsOpen.set(true)],
        ['Utility (I1-U)', () => utilityOpen.set(true)],
        ['the Hub (I1-H)', () => OpenRealmStore.set(true)],
        ["the Sidebar rail's character grid (#480)", () => charGridOpen.set(true)],
        ['the Home library through the real openHomeLibrary (I1-L)', () => openHomeLibrary()],
    ]

    test.each(surfaces)('I1: %s opened while the unit read is pending: the selection stays at Home after the read lands', async (_name, open) => {
        writeLastChaId('alpha')
        const end = startLastCharacterRestore()
        await drain()

        open()
        await landAlpha()

        expect(await end).toBe('superseded')
        expect(get(selectedCharID)).toBe(-1)
        expect(slot(1).lastInteraction).toBe(LONG_AGO)
        expect(localStorage.getItem(LAST_CHARACTER_KEY)).toBe('{"chaId":"alpha"}')
    })

    test('I1-L: the library is engaged, not a mere landing, when the restore is superseded', async () => {
        writeLastChaId('alpha')
        const end = startLastCharacterRestore()
        await drain()

        openHomeLibrary()
        await landAlpha()
        await end

        expect(homeView.libraryEngaged).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test('I1: a restore that starts with the library already open does not pick at all', async () => {
        writeLastChaId('alpha')
        openHomeLibrary()

        expect(await startLastCharacterRestore()).toBe('skipped')
        expect(readSpy).not.toHaveBeenCalled()
        expect(get(selectedCharID)).toBe(-1)
    })

    test('#480: a restore that starts with the rail\'s character grid already open does not pick at all', async () => {
        writeLastChaId('alpha')
        charGridOpen.set(true)

        expect(await startLastCharacterRestore()).toBe('skipped')
        expect(readSpy).not.toHaveBeenCalled()
        expect(get(selectedCharID)).toBe(-1)
    })

    // The embedded library is not a view: touching it sets the engaged flag, which is the only signal
    // the restore reads.
    test('S4a-R5: the library engaged while the unit read is pending: the selection stays at Home after the read lands', async () => {
        writeLastChaId('alpha')
        const end = startLastCharacterRestore()
        await drain()

        homeView.libraryEngaged = true
        await landAlpha()

        expect(await end).toBe('superseded')
        expect(get(selectedCharID)).toBe(-1)
        expect(slot(1).lastInteraction).toBe(LONG_AGO)
        expect(localStorage.getItem(LAST_CHARACTER_KEY)).toBe('{"chaId":"alpha"}')
    })

    test('S4a-R6: a restore that starts with the library already engaged does not pick at all', async () => {
        writeLastChaId('alpha')
        homeView.libraryEngaged = true

        const end = startLastCharacterRestore()
        await drain()
        expect(readSpy).not.toHaveBeenCalled()
        expect(get(selectedCharID)).toBe(-1)
        expect(await end).toBe('skipped')
    })
})

describe('the memory of a chat the restore opened, with the real sources', () => {
    const uses: Array<[string, () => void]> = [
        ['a press', () => { document.dispatchEvent(new Event('pointerdown', { bubbles: true })) }],
        ['a key', () => { document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' })) }],
        ['a wheel', () => { document.dispatchEvent(new Event('wheel', { bubbles: true })) }],
        ['the page turning hidden', () => { setVisibility('hidden') }],
        ['a pagehide', () => { window.dispatchEvent(new Event('pagehide')) }],
        ['the flush the desktop quit runs', () => { flushPageBeforeLeaving() }],
    ]

    test('R T12: a warm restore leaves no id behind until the chat is used', async () => {
        writeLastChaId('zero')
        const end = startLastCharacterRestore()

        expect(get(selectedCharID)).toBe(0)
        expect(remembered()).toBeNull()
        await end
    })

    test.each(uses)('R T13: %s remembers the opened chat', async (_name, use) => {
        const stop = startSaveOnHide()
        try {
            writeLastChaId('zero')
            showMessageList()
            await startLastCharacterRestore()
            await checks()
            expect(remembered()).toBeNull()

            setVisibility('visible')
            expect(remembered()).toBeNull()
            use()

            expect(remembered()).toBe('{"chaId":"zero"}')
        } finally {
            stop()
        }
    })

    test('R T21: the tail of the tap and a scroll are no use of the opened chat', async () => {
        writeLastChaId('zero')
        const list = showMessageList()
        document.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        await startLastCharacterRestore()

        for (const type of ['pointerup', 'click', 'keyup', 'scroll']) {
            document.dispatchEvent(new Event(type, { bubbles: true }))
        }
        list.dispatchEvent(new Event('scroll'))
        await checks()

        expect(remembered()).toBeNull()
    })

    test('R T23: an archived chat still being read is not remembered until its messages show', async () => {
        const chat = slot(0).chats[0]
        chat.message = [{ role: 'char', data: `${coldStorageHeader}unit-chat`, time: 1 }]
        showMessageList()
        await startLastCharacterRestore(undefined, { launchClaimed: true })

        selectedCharID.set(0)
        await checks()
        expect(remembered()).toBeNull()

        chat.message = [{ role: 'user', data: 'Hi', time: 1 }]
        await checks()
        expect(remembered()).toBe('{"chaId":"zero"}')
    })
})

describe('a launch whose last chat did not finish opening', () => {
    const KEY = 'risutanium.chat.opening'

    /** A group over the archived character, whose own chat is the marked one. */
    function installGroup(): void {
        installArchive()
        DBState.db.characters.push(fullCharacter('grp', { type: 'group', characters: ['alpha'] }))
    }

    const cases: Array<[string, () => void, string, number, boolean]> = [
        ['a warm character', installArchive, 'zero', 0, false],
        ['an archived character', installArchive, 'alpha', 1, true],
        ['a group with an archived member', installGroup, 'grp', 2, true],
    ]

    test.each(cases)('R T16: %s leaves the app on Home without a question, at every start', async (_name, install, chaId, index, readsUnit) => {
        localStorage.setItem(KEY, JSON.stringify([{ chaId, chatId: `${chaId}-chat` }]))
        writeLastChaId(chaId)
        for (let start = 0; start < 2; start++) {
            resetRetainedForTest()
            install()
            holdReads()
            vi.mocked(alertSelect).mockClear()

            const end = startLastCharacterRestore()
            await drain()
            if (readsUnit) {
                await landAlpha()
            }

            expect(await end, `start ${start}`).toBe('superseded')
            expect(alertSelect).not.toHaveBeenCalled()
            expect(get(selectedCharID)).toBe(-1)
            expect(slot(index).lastInteraction).toBe(LONG_AGO)
            expect(remembered()).toBe(`{"chaId":"${chaId}"}`)
        }
    })

    test('R T16: once the chat has opened normally, the next start reopens the character', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ chaId: 'zero', chatId: 'zero-chat' }]))
        writeLastChaId('zero')
        await startLastCharacterRestore()
        localStorage.removeItem(KEY)

        expect(await startLastCharacterRestore()).toBe('selected')
        expect(get(selectedCharID)).toBe(0)
    })
})
