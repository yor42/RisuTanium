// @vitest-environment jsdom

/**
 * The Import Character row of the addchar dialog in `AlertComp.svelte`. The press opens the file chooser in the same
 * turn (a browser accepts a chooser only from a user gesture) and the dialog stays up: a pick answers that prompt
 * with the picked files, nothing picked leaves it unanswered, and a pick for a dialog that is closed, covered or
 * replaced is dropped.
 *
 * Drives the REAL `AlertComp.svelte`, the real `alertAddCharacter` and `alertPrompts`, and the chooser harness of
 * `util.domPickerHarness.ts`. jsdom does not make an `inert` page unfocusable, so the focus assertions name the row
 * the dialog keeps focus on; the native chooser's own focus behaviour is a device row.
 */

import { flushSync, mount, unmount } from 'svelte'
import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { get, writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'
import 'src/ts/polyfill'

//#region module mocks (the set of AlertComp.toolProtocol.svelte.test.ts)

const { getFetchLogsSpy, getFetchDataSpy, aiLawAppliesSpy, getChatBranchesSpy } = vi.hoisted(() => ({
    getFetchLogsSpy: vi.fn(() => [] as unknown[]),
    getFetchDataSpy: vi.fn(() => ({}) as unknown),
    aiLawAppliesSpy: vi.fn(() => false),
    getChatBranchesSpy: vi.fn(() => [] as unknown[]),
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(
    import('src/ts/globalApi.svelte'),
    () =>
        ({
            forageStorage: {
                keys: vi.fn(async () => []),
                getItem: vi.fn(async () => null),
                setItem: vi.fn(async () => {}),
            },
            getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
            checkCharOrder: vi.fn(),
            requiresFullEncoderReload: { state: false },
            AppendableBuffer: class {},
            VirtualWriter: class {},
            LocalWriter: class {},
            BlankWriter: class {},
            downloadFile: vi.fn(),
            openURL: vi.fn(),
            loadAsset: vi.fn(),
            saveAsset: vi.fn(),
            readImage: vi.fn(),
            globalFetch: vi.fn(),
            aiWatermarkingLawApplies: vi.fn(() => false),
            changeChatTo: vi.fn(),
            hubURL: '',
            getFetchLogs: getFetchLogsSpy,
            getFetchData: getFetchDataSpy,
            aiLawApplies: aiLawAppliesSpy,
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('../../ts/stores.svelte')
    return {
        getDatabase: vi.fn((_options?: { snapshot?: boolean }) => DBState.db),
        getCurrentCharacter: vi.fn(() => DBState.db.characters?.[0]),
        changeToPreset: vi.fn(),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isMobile: false,
    isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'),
    getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    remove: vi.fn(),
    readDir: vi.fn(async () => []),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        MobileGUIStack: writable(0),
        MobileSideBar: writable(0),
        CharEmotion: writable(new Map()),
        OpenRealmStore: writable(false),
        MobileSearch: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { state: -1 },
        SettingsMenuIndex: writable(0),
        ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false),
        botMakerMode: writable(false),
        DynamicGUI: writable(false),
        sideBarClosing: writable(false),
        sideBarStore: writable({ tab: 0 }),
        PlaygroundStore: writable(0),
        QuickSettings: { open: false, index: 0 },
        SafeModeStore: writable(false),
        loadoutModalStore: { open: false },
        openPersonaList: writable(false),
        openPresetList: writable(false),
        additionalHamburgerMenu: writable([]),
        CharConfigSubMenu: writable(0),
        MobileGUI: writable(false),
        hypaV3ModalOpen: writable(false),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
        alertGenerationInfoStore: writable(null),
        disableHighlight: writable(false),
        popUpEditorStore: { open: false, value: '', mode: 'default', language: '' },
    } as unknown as typeof import('../../ts/stores.svelte')
})

vi.mock(import('../../ts/characters'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        changeChar: vi.fn(),
    }
})

vi.mock(import('../../ts/media/avatarThumb'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        getAvatarThumbSrc: vi.fn(async () => null),
    }
})

vi.mock(import('../../ts/sourcemap'), () => ({
    translateStackTrace: vi.fn(async (stackTrace: string) => ({ didTranslate: false, stackTrace })),
}) as unknown as typeof import('../../ts/sourcemap'))

vi.mock(import('src/ts/gui/branches'), () => ({
    getChatBranches: getChatBranchesSpy,
}) as unknown as typeof import('src/ts/gui/branches'))

vi.mock(import('src/ts/tokenizer'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        tokenize: vi.fn(async () => 7),
    }
})

vi.mock(import('../../ts/process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(),
}) as unknown as typeof import('../../ts/process/index.svelte'))

//#endregion

import { language } from 'src/lang'
import { alertStore, DBState } from '../../ts/stores.svelte'
import { initHotkey } from '../../ts/hotkey'
import { closeDialogForBack } from '../../ts/alertBack'
import { ANSWER_GUARD_MS, answerShownPrompt, resetAlertPromptsForTests } from '../../ts/alertPrompts'
import { alertAddCharacter, alertError, alertGenerationInfoStore, type alertData } from '../../ts/alert'
import { installAlertFocusReturn } from '../../ts/alertFocusReturn'
import { clearAlertOpener } from '../../ts/alertOpener'
import { resetPickOpenerForTest, takePickOpener } from '../../ts/pickOpener'
import { installDomPicker, type DomPicker } from '../../ts/util.domPickerHarness'
import AlertComp from './AlertComp.svelte'

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []
let picker: DomPicker
let stopFocusReturn: (() => void) | null = null

function mountAlertComp(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(AlertComp, { target, props: {} }))
    return target
}

async function settle(): Promise<void> {
    flushSync()
    await tickFake()
    flushSync()
    await Promise.resolve()
}

/** One millisecond past the pause during which a prompt ignores an answer. */
async function pastGuard(): Promise<void> {
    await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
    await settle()
}

async function afterAnswer(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0)
    await settle()
}

function capture<T>(promise: Promise<T>): { settled: boolean, value: T | undefined } {
    const box: { settled: boolean, value: T | undefined } = { settled: false, value: undefined }
    void promise.then((value) => {
        box.settled = true
        box.value = value
    })
    return box
}

function arrangeDatabase(): void {
    DBState.db = {
        characters: [],
        modules: [],
        enabledModules: [],
        botPresets: [],
        botPresetsId: 0,
        hotkeys: [],
    } as unknown as Database
    alertGenerationInfoStore.set({
        genInfo: { inputTokens: 1, outputTokens: 1, maxContext: 10, model: 'm', generationId: 'g' },
        idx: 0,
    } as never)
}

/** A button whose own text, or the text of one of its labels, is `label`. */
function buttonByText(target: HTMLElement, label: string): HTMLButtonElement {
    const found = Array.from(target.querySelectorAll('button')).find((button) =>
        button.textContent?.trim() === label
        || Array.from(button.querySelectorAll('span')).some((span) => span.textContent?.trim() === label))
    if (!found) throw new Error(`no button named "${label}" is mounted`)
    return found
}

const importRow = (target: HTMLElement) => buttonByText(target, language.importCharacter)

function pngFile(name: string): File {
    return new File([Uint8Array.from([1, 2, 3])], name, { type: 'image/png' })
}

/** The addchar dialog is mounted, its prompt is on screen and past the answer guard. */
async function openAddChar(): Promise<{ target: HTMLElement, result: ReturnType<typeof capture<{ choice: string, files: File[] | null }>>, prompt: alertData }> {
    vi.useFakeTimers()
    arrangeDatabase()
    const target = mountAlertComp()
    await settle()
    const result = capture(alertAddCharacter())
    await settle()
    await pastGuard()
    return { target, result, prompt: get(alertStore) as alertData }
}

beforeAll(() => {
    initHotkey()
})

beforeEach(() => {
    picker = installDomPicker()
})

afterEach(async () => {
    picker.restore()
    stopFocusReturn?.()
    stopFocusReturn = null
    clearAlertOpener()
    resetPickOpenerForTest()
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    vi.useRealTimers()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' } as never)
})

afterAll(() => {
    alertStore.set({ type: 'none', msg: '' } as never)
})

describe('Import Character row opens the chooser inside the press', () => {
    test('regression: the chooser is open synchronously after the press and the dialog stays unanswered', async () => {
        const { target, result, prompt } = await openAddChar()

        importRow(target).click()

        expect(picker.inputs).toHaveLength(1)
        expect(picker.settings()).toEqual({ accept: '*', multiple: true })
        await afterAnswer()
        expect(get(alertStore)).toBe(prompt)
        expect(result.settled).toBe(false)
    })

    test('a pick answers the same prompt with the picked File objects, once', async () => {
        const { target, result } = await openAddChar()
        const first = pngFile('one.png')
        const second = pngFile('two.png')

        importRow(target).click()
        picker.pick([first, second])
        await afterAnswer()

        expect(result.settled).toBe(true)
        expect(result.value?.choice).toBe('importCharacter')
        expect(result.value?.files).toEqual([first, second])
        expect(result.value?.files?.[0]).toBe(first)
        expect(get(alertStore).type).toBe('none')

        const next = capture(alertAddCharacter())
        await settle()
        expect(answerShownPrompt('importCharacter')).toBe(true)
        await afterAnswer()
        expect(next.value).toEqual({ choice: 'importCharacter', files: null })
    })

    test('a closed chooser and an empty confirmation leave the same dialog shown, and Cancel then answers cancel', async () => {
        const { target, result, prompt } = await openAddChar()

        importRow(target).click()
        picker.cancel()
        await afterAnswer()
        expect(get(alertStore)).toBe(prompt)
        expect(result.settled).toBe(false)

        importRow(target).click()
        picker.emptyChange()
        await afterAnswer()
        expect(get(alertStore)).toBe(prompt)
        expect(result.settled).toBe(false)

        buttonByText(target, language.cancel).click()
        await afterAnswer()
        expect(result.value).toEqual({ choice: 'cancel', files: null })
    })

    test('focus returns to the Import row after a cancelled chooser took it away', async () => {
        const page = document.createElement('button')
        document.body.appendChild(page)
        page.focus()
        stopFocusReturn = installAlertFocusReturn()
        const { target } = await openAddChar()
        const row = importRow(target)

        row.focus()
        row.click()
        row.blur()
        picker.cancel()
        await afterAnswer()

        expect(document.activeElement).toBe(row)
    })

    test('Back while the chooser is open answers cancel, and the cancelled chooser focuses nothing', async () => {
        const { target, result } = await openAddChar()
        const row = importRow(target)
        const focus = vi.spyOn(row, 'focus')

        row.click()
        closeDialogForBack()
        await afterAnswer()
        expect(result.value).toEqual({ choice: 'cancel', files: null })

        picker.cancel()
        await afterAnswer()
        expect(focus).not.toHaveBeenCalled()
    })

    test('a late pick for a closed dialog does not answer a newer addchar prompt', async () => {
        const { target } = await openAddChar()
        importRow(target).click()
        closeDialogForBack()
        await afterAnswer()

        const newer = capture(alertAddCharacter())
        await settle()
        await pastGuard()
        const newerPrompt = get(alertStore)
        picker.pick([pngFile('late.png')])
        await afterAnswer()

        expect(get(alertStore)).toBe(newerPrompt)
        expect(newer.settled).toBe(false)
    })

    test('a pick while an error covers the dialog is dropped, and the dialog returns unanswered', async () => {
        const { target, result, prompt } = await openAddChar()
        importRow(target).click()
        alertError('covered')
        await afterAnswer()

        picker.pick([pngFile('covered.png')])
        await afterAnswer()
        expect(get(alertStore).type).toBe('error')
        expect(result.settled).toBe(false)

        alertStore.set({ type: 'none', msg: '' } as never)
        await afterAnswer()
        expect(get(alertStore)).toBe(prompt)
        expect(result.settled).toBe(false)

        await pastGuard()
        buttonByText(target, language.cancel).click()
        await afterAnswer()
        expect(result.value).toEqual({ choice: 'cancel', files: null })
    })

    test('a chooser that closes while an error covers the dialog does not move focus into the hidden dialog', async () => {
        const { target } = await openAddChar()
        const row = importRow(target)
        const focus = vi.spyOn(row, 'focus')
        row.click()
        alertError('covered')
        await afterAnswer()
        ;(document.activeElement as HTMLElement | null)?.blur()

        picker.cancel()
        await afterAnswer()

        expect(focus).not.toHaveBeenCalled()
    })

    test('guard: after a pick focus returns to the control that opened the dialog and the card after it gets that control', async () => {
        const page = document.createElement('button')
        document.body.appendChild(page)
        page.focus()
        stopFocusReturn = installAlertFocusReturn()
        const { target } = await openAddChar()

        importRow(target).click()
        picker.pick([pngFile('card.png')])
        await afterAnswer()
        await afterAnswer()

        expect(document.activeElement).toBe(page)
        expect(takePickOpener()).toBe(page)
    })
})
