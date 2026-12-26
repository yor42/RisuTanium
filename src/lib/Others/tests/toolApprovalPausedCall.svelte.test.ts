// @vitest-environment happy-dom

/**
 * The window of a waiting call of a scheduled run, through the real prompt queue: only the Deny button denies, and every
 * other way out leaves the question waiting. REAL: `AlertComp.svelte`, the prompt component, the document keydown listener of
 * `initHotkey()`, the Back route and the alert functions; a plain `writable` stands in for `alertStore`. The module mocks
 * copy `AlertComp.keyAnswers.svelte.test.ts`.
 */

import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { tickFake } from '../../../ts/tests/svelteTick.test-helpers'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from 'src/ts/platform'
import type { alertData, ToolApprovalView } from 'src/ts/alert'
import 'src/ts/polyfill'

//#region module mocks (see file header)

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
            getFetchLogs: vi.fn(() => []),
            getFetchData: vi.fn(() => ({})),
            aiLawApplies: vi.fn(() => false),
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        getDatabase: vi.fn((options?: { snapshot?: boolean }) => DBState.db),
        getCurrentCharacter: vi.fn(() => DBState.db.characters?.[0]),
        changeToPreset: vi.fn(),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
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

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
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
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/characters'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        changeChar: vi.fn(),
    }
})

vi.mock(import('src/ts/media/avatarThumb'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        getAvatarThumbSrc: vi.fn(async () => null),
    }
})

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(),
}) as unknown as typeof import('src/ts/process/index.svelte'))

//#endregion

import { language } from 'src/lang'
import { alertStore, DBState } from 'src/ts/stores.svelte'
import { initHotkey } from 'src/ts/hotkey'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { ANSWER_GUARD_MS, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { alertPausedCall, alertToolApproval } from 'src/ts/alert'
import { buildPauseEntry } from 'src/ts/process/utility/schedules/pausedCall'
import AlertComp from '../AlertComp.svelte'

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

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

/** The view the answer flow builds from the entry a paused write stores. */
function pausedView(extra: Partial<ToolApprovalView> = {}): ToolApprovalView {
    const entry = buildPauseEntry({
        blob: { text: 'Tidy the notes' },
        arm: { hash: 'a'.repeat(64), at: 1 },
        itemAt: 1,
        assistant: '11111111-2222-4333-8444-555555555555',
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'a.txt', text: 'new' }, pre: 'absent' },
        request: {
            summary: 'folder_write a.txt',
            kind: 'mutating',
            view: {
                action: [], instructionTarget: false, replacement: null, offerAlways: false,
                folder: { action: { kind: 'create', path: 'a.txt' }, diff: null, size: null, undo: 'available' },
            },
        },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
    })!
    return { ...entry.ask.view, server: 'folder', summary: entry.ask.summary, laterLabel: language.scheduledRuns.pauseLater, ...extra }
}

const shown = (): alertData => get(alertStore)

async function open<T>(asked: Promise<T>): Promise<{ target: HTMLElement, answers: T[] }> {
    const answers: T[] = []
    void asked.then((value) => { answers.push(value) })
    const target = mountAlertComp()
    await settle()
    await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
    await settle()
    expect(shown().type).toBe('toolApproval')
    return { target, answers }
}

function button(target: HTMLElement, label: string): HTMLButtonElement | undefined {
    return [...target.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label)
}

async function pressEscape(): Promise<void> {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await vi.advanceTimersByTimeAsync(0)
    await settle()
}

async function click(target: HTMLElement, label: string): Promise<void> {
    button(target, label)!.click()
    await vi.advanceTimersByTimeAsync(0)
    await settle()
}

/** A value written to the store as the press of a button writes it. */
async function write(msg: string): Promise<void> {
    alertStore.set({ type: 'none', msg })
    await vi.advanceTimersByTimeAsync(0)
    await settle()
}

beforeAll(() => {
    initHotkey()
})

beforeEach(() => {
    vi.useFakeTimers()
    DBState.db = { characters: [] } as unknown as Database
    resetBackHandlersForTests()
})

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => { })
    }
    mountedTargets.splice(0).forEach((target) => target.remove())
    document.body.replaceChildren()
    vi.useRealTimers()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
    vi.clearAllMocks()
})

describe('the window of a waiting call', () => {
    test('Escape answers later', async () => {
        const { answers } = await open(alertPausedCall(pausedView()))

        await pressEscape()

        expect(answers).toEqual(['later'])
    })

    test('Back answers later', async () => {
        const { answers } = await open(alertPausedCall(pausedView()))

        expect(dispatchBack()).toBe(true)
        await vi.advanceTimersByTimeAsync(0)

        expect(answers).toEqual(['later'])
    })

    test.each([
        ['Decide later', () => language.scheduledRuns.pauseLater, 'later'],
        ['Deny', () => language.toolApprovalDeny, 'deny'],
        ['Allow once', () => language.toolApprovalAllowOnce, 'once'],
    ])('the %s button answers %s', async (_name, label, expected) => {
        const { target, answers } = await open(alertPausedCall(pausedView()))

        await click(target, label())

        expect(answers).toEqual([expected])
    })

    test('Decide later is the last button, and "always" answers only when offered', async () => {
        const offered = pausedView({ offerAlways: true, assistantFolder: true, runClass: 'folder-write', changeLimit: 20 })
        const { target, answers } = await open(alertPausedCall(offered))

        const labels = [...target.querySelectorAll('[data-tool-approval-actions] button')].map((candidate) => candidate.textContent?.trim())
        expect(labels).toEqual([
            language.toolApprovalAllowOnce, language.toolApprovalAllowAlwaysAssistantChanges, language.toolApprovalDeny, language.scheduledRuns.pauseLater,
        ])
        await click(target, language.toolApprovalAllowAlwaysAssistantChanges)

        expect(answers).toEqual(['always'])
    })

    test.each(['always', 'run', 'server', 'stop', 'yes', ''])('the answer "%s" that the window did not offer is later', async (msg) => {
        const { answers } = await open(alertPausedCall(pausedView()))

        await write(msg)

        expect(answers).toEqual(['later'])
    })

    test('a blocked Allow once is not offered and its answer is later, and the notes show as text', async () => {
        const { target, answers } = await open(alertPausedCall(pausedView({ onceBlocked: true, notes: ['<b>turn it on</b>'] })))

        expect(button(target, language.toolApprovalAllowOnce)).toBeUndefined()
        const note = target.querySelector('[data-tool-approval-note]')!
        expect(note.getAttribute('role')).toBe('note')
        expect(note.textContent).toBe('<b>turn it on</b>')
        expect(note.querySelector('b')).toBeNull()

        await write('once')

        expect(answers).toEqual(['later'])
    })
})

describe('the window of a chat approval is unchanged', () => {
    test('Escape denies, and there is no Decide later, no note, and Allow once is offered', async () => {
        const view = pausedView()
        delete view.laterLabel
        const { target, answers } = await open(alertToolApproval(view))

        expect(button(target, language.scheduledRuns.pauseLater)).toBeUndefined()
        expect(target.querySelector('[data-tool-approval-note]')).toBeNull()
        expect(button(target, language.toolApprovalAllowOnce)).toBeDefined()
        await pressEscape()

        expect(answers).toEqual(['deny'])
    })
})
