// @vitest-environment jsdom

/**
 * The host of a Sync beside the rest of the app: the real `AlertComp`, `TaskHost`, `AlertInertScope` and `SyncHost`, wired as
 * `App.svelte` wires them (`SyncHostHarness.svelte`, and a source check that App does). T1-ALERT: an alert raised by other
 * code is on screen over every sync screen, holds the focus and answers, and the sync screen comes back with its drafts.
 * T1-UNSAVED (screen half) and T1-COVER (component half).
 *
 * The module mocks copy `TaskHost.yield.svelte.test.ts`: none of it is exercised here, but the component graph needs it to
 * import.
 */

import { writable } from 'svelte/store'
import { vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'
import 'src/ts/polyfill'

//#region module mocks (see file header)

const platformBox = vi.hoisted(() => ({ android: false }))
vi.mock(import('../../ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...await importOriginal(),
    isAndroidTransport: () => platformBox.android,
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
            getFetchLogs: vi.fn(() => []),
            getFetchData: vi.fn(() => ({})),
            aiLawApplies: vi.fn(() => false),
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('../../ts/stores.svelte')
    return {
        getDatabase: vi.fn((options?: { snapshot?: boolean }) => DBState.db),
        getCurrentCharacter: vi.fn(() => DBState.db.characters?.[0]),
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

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        MobileGUIStack: writable([]),
        CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }),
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
        PlaygroundStore: writable({ open: false }),
        QuickSettings: writable([]),
        additionalHamburgerMenu: writable([]),
        CharConfigSubMenu: writable(0),
        MobileGUI: writable(false),
        hypaV3ModalOpen: writable(false),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
        alertGenerationInfoStore: writable(null),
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
    getChatBranches: vi.fn(() => []),
}) as unknown as typeof import('src/ts/gui/branches'))

//#endregion

import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { ANSWER_GUARD_MS, resetAlertPromptsForTests } from '../../ts/alertPrompts'
import { language } from 'src/lang'
import { alertConfirm, alertError } from '../../ts/alert'
import { alertStore } from '../../ts/stores.svelte'
import { holdPageCover, alertTask, resetTaskHostForTests } from '../../ts/alertTask.svelte'
import { resetBackHandlersForTests } from '../../ts/backHandlers'
import {
    answerScreen, closeScreen, hostState, openScreen, resetHostStateForTests, showScreen, type ScreenAnswer, type ScreenBody,
} from '../../ts/syncFolder/hostState.svelte'
import { unsavedPrompt, type DialogText } from '../../ts/syncFolder/texts'
import type { SyncAsk } from '../../ts/drive/sync/syncAsk'
import SyncHostHarness from './SyncHostHarness.svelte'

const mounted: Array<{ app: unknown, target: HTMLElement }> = []
const releases: (() => void)[] = []

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(async () => {
    for (const { app, target } of mounted.splice(0)) {
        await unmount(app as never).catch(() => {})
        target.remove()
    }
    for (const release of releases.splice(0)) release()
    document.body.replaceChildren()
    vi.useRealTimers()
    resetHostStateForTests()
    resetTaskHostForTests()
    resetAlertPromptsForTests()
    resetBackHandlersForTests()
    platformBox.android = false
    alertStore.set({ type: 'none', msg: '' } as never)
    vi.clearAllMocks()
})

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tickFake()
        await Promise.resolve()
    }
    flushSync()
}

async function show(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ app: mount(SyncHostHarness, { target, props: {} }), target })
    releases.push(holdPageCover())
    await settle()
    return target
}

const layer = () => document.querySelector('[data-part="sync-folder-dialog"], [data-part="password-prompt-root"], [data-part="sync-folder-pull"]')
const byPart = <T extends HTMLElement = HTMLElement>(part: string) => document.querySelector<T>(`[data-part="${part}"]`)
const button = (root: Element, text: string) => [...root.querySelectorAll('button')].find(held => held.textContent?.trim() === text)!
/** Svelte sets `inert` as a property, which the test DOM does not reflect to an attribute, so both are read. */
function inertAbove(element: Element): boolean {
    for (let held: Element | null = element; held !== null; held = held.parentElement) {
        if (held.hasAttribute('inert') || (held as HTMLElement).inert === true) return true
    }
    return false
}

const ASK = { case: 'publish' } as unknown as SyncAsk

function dialogOf(patch: Partial<DialogText> = {}): DialogText {
    return {
        title: 'Which data?',
        lines: ['Choose one.'],
        stores: [],
        storesNote: null,
        choices: [
            { option: { kind: 'cancel' }, label: language.cancel, sub: null, consequence: '', note: null, danger: false, diff: null },
            { option: { kind: 'mine' }, label: 'Keep', sub: null, consequence: 'It is kept.', note: null, danger: false, diff: null },
        ],
        note: null,
        ...patch,
    }
}

const STORE: DialogText['stores'][number] = {
    id: 'plugin-safe', legend: 'Plugin data', note: null, initial: 'later',
    picks: [{ pick: 'later', text: 'Decide later' }, { pick: 'mine', text: 'This PC' }, { pick: 'synced', text: 'Synced' }],
}

interface Scene {
    readonly name: string
    open(): Promise<ScreenAnswer> | void
    /** Changes something the person picked or typed, to see it survive. */
    edit?(): void
    check?(): void
}

const SCENES: readonly Scene[] = [
    {
        name: 'the pull screen',
        open: () => showScreen({ kind: 'pulling' }),
        check: () => expect(document.activeElement?.getAttribute('data-part')).toBe('pattern-task-title'),
    },
    {
        name: 'a question',
        open: () => openScreen({ kind: 'question', ask: ASK, dialog: dialogOf({ stores: [STORE] }) }, { picks: { 'plugin-safe': 'later' } }),
        edit: () => document.querySelector<HTMLInputElement>('input[type="radio"][value="mine"]')!.click(),
        check: () => {
            expect(hostState.draft.picks).toEqual({ 'plugin-safe': 'mine' })
            expect(document.querySelector<HTMLInputElement>('input[type="radio"][value="mine"]')!.checked).toBe(true)
            expect(document.activeElement?.textContent?.trim()).toBe(language.cancel)
        },
    },
    {
        name: 'the password prompt',
        open: () => openScreen({ kind: 'password', message: 'Type it.' }),
        check: () => expect(document.activeElement?.getAttribute('data-part')).toBe('password-prompt-field'),
    },
    {
        name: 'a set-up form',
        open: () => openScreen({ kind: 'setup', mode: 'name', folderLabel: 'sync', problem: null }, { name: 'Office' }),
        edit: () => {
            const field = byPart<HTMLInputElement>('sync-folder-name')!
            field.value = 'Office two'
            field.dispatchEvent(new Event('input', { bubbles: true }))
        },
        check: () => expect(byPart<HTMLInputElement>('sync-folder-name')!.value).toBe('Office two'),
    },
    {
        name: 'the restart screen',
        open: () => openScreen({ kind: 'restart', lines: ['Done.', 'Restart.'] }),
        check: () => expect(document.activeElement?.getAttribute('data-part')).toBe('sync-folder-restart'),
    },
]

describe('T1-ALERT: an alert of other code over a sync screen (mutant M44)', () => {
    test.each(SCENES)('$name steps aside, and comes back after yes, no and OK', async scene => {
        await show()
        void scene.open()
        await settle()
        expect(layer()).not.toBeNull()
        scene.edit?.()
        await settle()

        for (const [raise, label, result] of [
            [() => alertConfirm('Overwrite?'), 'YES', true],
            [() => alertConfirm('Again?'), 'NO', false],
            [() => alertError('ERR::synthetic'), language.alertComp.ok, undefined],
        ] as const) {
            const answer = raise()
            await settle()
            expect(layer(), 'the sync screen while the alert is up').toBeNull()
            const box = document.querySelector('[data-alert-box]')!
            expect(box).not.toBeNull()
            expect(inertAbove(box), 'the alert is outside every inert scope').toBe(false)
            expect(box.contains(document.activeElement), 'focus is inside the alert').toBe(true)
            await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
            button(box, label).click()
            await vi.advanceTimersByTimeAsync(0)
            await settle()
            if (result !== undefined) expect(await answer).toBe(result)
            expect(layer(), 'the sync screen after the alert').not.toBeNull()
            expect(document.activeElement).not.toBe(document.body)
        }
        scene.check?.()
    })
})

describe('T1-UNSAVED (screen half): the question lies on top of the pull screen', () => {
    test('Cancel has the focus, the pull screen is inert, and it stays after the answer', async () => {
        await show()
        showScreen({ kind: 'pulling' })
        await settle()
        const pull = byPart('pattern-task-root')!
        const asked = openScreen({ kind: 'unsaved', prompt: unsavedPrompt(), behind: 'pulling' })
        await settle()
        expect(byPart('pattern-task-root'), 'the same pull screen stays').toBe(pull)
        expect(inertAbove(pull)).toBe(true)
        expect(inertAbove(byPart('sync-folder-dialog')!)).toBe(false)
        expect(document.activeElement?.textContent?.trim()).toBe(language.cancel)
        const discard = byPart<HTMLButtonElement>('sync-folder-confirm')!
        expect(discard.textContent?.trim()).toBe(language.syncFolder.dialog.discard)
        expect(discard.getAttribute('data-variant')).toBe('danger')
        byPart<HTMLButtonElement>('sync-folder-cancel')!.click()
        expect(await asked).toEqual({ kind: 'prompt', confirmed: false })
    })
})

describe('the pull screen', () => {
    test('has no Cancel, names no steps, says why, and Escape does nothing', async () => {
        await show()
        showScreen({ kind: 'pulling' })
        await settle()
        expect(byPart('pattern-task-cancel')).toBeNull()
        expect(byPart('pattern-task-cancel-reason')!.textContent).toBe(language.syncFolder.cannotCancel)
        expect(document.activeElement?.textContent).toBe(language.syncFolder.cardTitle)
        const before = hostState.screen!.id
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await settle()
        expect(hostState.screen?.id).toBe(before)
        expect(byPart('pattern-task-root')).not.toBeNull()
    })

    test('a task opened beside it does not replace it, and the page stays covered (mutant M17 component half)', async () => {
        const target = await show()
        showScreen({ kind: 'pulling' })
        await settle()
        const task = alertTask({ title: 'Other', steps: [{ label: 'x' }] })
        await settle()
        expect(document.querySelector('[data-part="sync-folder-pull"]')).not.toBeNull()
        task.close()
        await settle()
        expect(inertAbove(target.querySelector('[data-test="page"]')!)).toBe(true)
    })
})

describe('T9: the line under the take-over card', () => {
    test.each([
        [true, "Don't lock the screen or switch to another app until this finishes."],
        [false, undefined],
    ] as const)('on a phone %s', async (android, line) => {
        platformBox.android = android
        await show()
        showScreen({ kind: 'pulling' })
        await settle()
        expect(byPart('pattern-task-root')).not.toBeNull()
        expect(byPart('pattern-task-subtitle')?.textContent).toBe(line)
    })
})

describe('the focus never stays on the body', () => {
    test('after two screens in quick succession', async () => {
        await show()
        void openScreen({ kind: 'question', ask: ASK, dialog: dialogOf() })
        await settle()
        answerScreen(hostState.screen!.id, { kind: 'cancel' })
        showScreen({ kind: 'pulling' })
        closeScreen()
        void openScreen({ kind: 'result', lines: ['Up to date.'] })
        await settle()
        expect(document.activeElement).not.toBe(document.body)
        expect(document.activeElement?.textContent?.trim()).toBe(language.alertComp.ok)
    })
})

describe('App.svelte wires the host as the harness does', () => {
    const app = readFileSync(path.resolve('src/App.svelte'), 'utf8').replace(/\r\n/g, '\n')

    test('after TaskHost, inside the overlay host, outside every AlertInertScope, with the yield rule of TaskHost', () => {
        const overlay = app.slice(app.indexOf('<div class="overlay-host"'))
        const taskHost = overlay.indexOf('<TaskHost yielded={coversPage($alertStore.type)} />')
        const host = overlay.indexOf('<m.default yielded={coversPage($alertStore.type)} />', taskHost)
        const firstScope = overlay.indexOf('<AlertInertScope>')
        expect(taskHost).toBeGreaterThan(0)
        expect(host).toBeGreaterThan(taskHost)
        expect(firstScope).toBeGreaterThan(host)
    })

    test('loaded only while a screen is set, with a lazy import', () => {
        expect(app).toContain("{#if syncHostState.screen !== null}\n        {#await loadSyncHost() then m}")
        expect(app).toContain("lazySurface(() => import('./lib/SyncFolder/SyncHost.svelte'), () => {})")
        expect(app).not.toMatch(/import\s+SyncHost/)
    })
})
