// @vitest-environment happy-dom

/**
 * The third button of a confirm that offers a stop: shown only with `stopLabel`, answers `stop` through the alert store like
 * No and Yes, and a plain confirm keeps its two buttons. Drives the REAL `AlertComp.svelte` and the real alert functions;
 * the module mocks copy `AlertComp.keyAnswers.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'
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
    const { DBState } = await import('../../ts/stores.svelte')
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

vi.mock(import('../../ts/stores.svelte'), () => {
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

vi.mock(import('../../ts/process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(),
}) as unknown as typeof import('../../ts/process/index.svelte'))

//#endregion

import { alertStore } from '../../ts/stores.svelte'
import { resetAlertPromptsForTests } from '../../ts/alertPrompts'
import { alertConfirm } from '../../ts/alert'
import { createAppDataAsker } from '../../ts/process/utility/appDataAsker'
import { abortUtilityRun, startUtilityRun } from '../../ts/process/utility/utilityRuns.svelte'
import { language } from '../../lang'
import AlertComp from './AlertComp.svelte'

/** One millisecond past the pause during which a prompt or a notice ignores Enter. */
const PAUSE_MS = 401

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

function buttonNamed(target: HTMLElement, name: string): HTMLButtonElement {
    const found = Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === name)
    if (!found) {
        throw new Error(`no button named "${name}" is mounted`)
    }
    return found
}

afterEach(async () => {
    const instances = mountedInstances.splice(0)
    for (const instance of instances) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    vi.useRealTimers()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' } as never)
    vi.clearAllMocks()
})


const GUARD_MS = 401

function actions(target: HTMLElement): HTMLElement {
    const found = target.querySelector<HTMLElement>('[data-part="pattern-warn-actions"]')
    if (!found) {
        throw new Error('no action row is mounted')
    }
    return found
}

describe('AlertComp.svelte ask dialog with a stop button', () => {
    test('R T-STOP2: the dialog shows No, the stop label and Yes in a row of three; the stop button answers stop and onStop runs once', async () => {
        vi.useFakeTimers()
        const onStop = vi.fn()
        const answers: boolean[] = []
        void alertConfirm('Read Bob?', { stop: { label: 'Stop reply', onStop } }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        expect(actions(target).getAttribute('data-count')).toBe('3')
        expect(Array.from(actions(target).querySelectorAll('button')).map((button) => button.textContent?.trim())).toEqual([language.alertComp.no, 'Stop reply', language.alertComp.yes])
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, 'Stop reply').click()
        await settle()
        expect(answers).toEqual([false])
        expect(onStop).toHaveBeenCalledTimes(1)
    })

    test('C T-STOP3: a plain confirm shows No and Yes in a row of two, with no stop button', async () => {
        vi.useFakeTimers()
        void alertConfirm('Proceed?')
        const target = mountAlertComp()
        await settle()
        expect(actions(target).getAttribute('data-count')).toBe('2')
        expect(Array.from(actions(target).querySelectorAll('button')).map((button) => button.textContent?.trim())).toEqual([language.alertComp.no, language.alertComp.yes])
    })

    test('C: No on the dialog with a stop button answers no and does not run onStop', async () => {
        vi.useFakeTimers()
        const onStop = vi.fn()
        const answers: boolean[] = []
        void alertConfirm('Read Bob?', { stop: { label: 'Stop reply', onStop } }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, language.alertComp.no).click()
        await settle()
        expect(answers).toEqual([false])
        expect(onStop).not.toHaveBeenCalled()
    })
})
describe('the stop button on the app-data question, through the real queue and the real run registry', () => {
    test('R T-STOP8: Stop on the card aborts this run, answers false, and grants nothing', async () => {
        vi.useFakeTimers()
        const run = startUtilityRun('conversation-1')!
        const ask = createAppDataAsker({ signal: run.signal, onStop: () => { abortUtilityRun(run.id) } })
        const answers: Array<boolean | 'conversation' | 'always' | 'auto'> = []
        void ask({ kind: 'character', id: 'bob', name: 'Bob' }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        expect(target.textContent).toContain(language.utility.appDataAskCharacter('Bob'))
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, language.utility.appDataAskStop).click()
        await settle()
        expect(answers).toEqual([false])
        expect(run.signal.aborted).toBe(true)
        run.end()
    })

    test('T-STOP9: Stop on the first of two questions withdraws the second before it is shown', async () => {
        vi.useFakeTimers()
        const run = startUtilityRun('conversation-2')!
        const ask = createAppDataAsker({ signal: run.signal, onStop: () => { abortUtilityRun(run.id) } })
        const answers: Record<string, boolean | 'conversation' | 'always' | 'auto'> = {}
        void ask({ kind: 'character', id: 'bob', name: 'Bob' }).then((answer) => { answers.bob = answer })
        void ask({ kind: 'character', id: 'cy', name: 'Cy' }).then((answer) => { answers.cy = answer })
        const target = mountAlertComp()
        await settle()
        expect(target.textContent).toContain('Bob')
        expect(target.textContent).not.toContain('Cy')
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, language.utility.appDataAskStop).click()
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        await settle()
        expect(answers).toEqual({ bob: false, cy: false })
        expect(target.textContent).not.toContain('Cy')
        expect(run.signal.aborted).toBe(true)
        run.end()
    })
})

describe('E9 the wider button of the ask dialog', () => {
    test('E9-T10: wider shows No, Stop, the wider label and Yes in a row of four; the wider button resolves wider', async () => {
        vi.useFakeTimers()
        const answers: Array<boolean | 'wider'> = []
        void alertConfirm('Read Bob?', { stop: { label: 'Stop reply', onStop: vi.fn() }, wider: { label: 'Allow for this conversation' } }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        expect(actions(target).getAttribute('data-count')).toBe('4')
        expect(Array.from(actions(target).querySelectorAll('button')).map((button) => button.textContent?.trim())).toEqual([language.alertComp.no, 'Stop reply', 'Allow for this conversation', language.alertComp.yes])
        expect(buttonNamed(target, language.alertComp.yes).getAttribute('data-variant')).toBe('confirm')
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, 'Allow for this conversation').click()
        await settle()
        expect(answers).toEqual(['wider'])
    })

    test('E9-T10: an abort of a prompt that offers wider answers false, never wider', async () => {
        vi.useFakeTimers()
        const answers: Array<boolean | 'wider'> = []
        const controller = new AbortController()
        void alertConfirm('Read Bob?', { signal: controller.signal, wider: { label: 'Allow for this conversation' } }).then((answer) => { answers.push(answer) })
        mountAlertComp()
        await settle()
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        controller.abort()
        await settle()
        expect(answers).toEqual([false])
    })

    test('E9-T10b: a confirm that did not offer wider never resolves wider, whatever the store says, and shows no such button', async () => {
        vi.useFakeTimers()
        const answers: boolean[] = []
        void alertConfirm('Proceed?').then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        expect(actions(target).getAttribute('data-count')).toBe('2')
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        alertStore.set({ type: 'none', msg: 'wider' } as never)
        await settle()
        expect(answers).toEqual([false])
    })

    test('E9: through the real asker the wider button answers conversation, and the private card shows no wider button', async () => {
        vi.useFakeTimers()
        const ask = createAppDataAsker({ signal: new AbortController().signal, offerConversation: true })
        const answers: Array<boolean | 'conversation' | 'always' | 'auto'> = []
        void ask({ kind: 'character', id: 'bob', name: 'Bob' }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, language.utility.appDataAskConversation).click()
        await settle()
        expect(answers).toEqual(['conversation'])
        void ask({ kind: 'private-character', id: 'bob', name: 'Bob' })
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        await settle()
        expect(target.textContent).toContain(language.utility.appDataAskPrivate('Bob'))
        expect(target.textContent).not.toContain(language.utility.appDataAskConversation)
    })
})

describe('the Always allow button of the ask dialog', () => {
    test('Q2 (NR) five buttons in order in a row of five; the Always button resolves always', async () => {
        vi.useFakeTimers()
        const answers: Array<boolean | 'wider' | 'always'> = []
        void alertConfirm('Read Bob?', {
            stop: { label: 'Stop reply', onStop: vi.fn() }, wider: { label: 'Allow for this conversation' }, always: { label: 'Always allow' },
        }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        expect(actions(target).getAttribute('data-count')).toBe('5')
        expect(Array.from(actions(target).querySelectorAll('button')).map((button) => button.textContent?.trim()))
            .toEqual([language.alertComp.no, 'Stop reply', 'Allow for this conversation', 'Always allow', language.alertComp.yes])
        expect(buttonNamed(target, 'Always allow').getAttribute('data-variant')).toBeNull()
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        buttonNamed(target, 'Always allow').click()
        await settle()
        expect(answers).toEqual(['always'])
    })

    test('Q2 (NR) a confirm that did not offer always shows no such button and never resolves always, whatever the store says', async () => {
        vi.useFakeTimers()
        const answers: Array<boolean | 'wider'> = []
        void alertConfirm('Read Bob?', { wider: { label: 'Allow for this conversation' } }).then((answer) => { answers.push(answer) })
        const target = mountAlertComp()
        await settle()
        expect(actions(target).getAttribute('data-count')).toBe('3')
        expect(target.textContent).not.toContain(language.utility.appDataAskAlways)
        await vi.advanceTimersByTimeAsync(GUARD_MS)
        alertStore.set({ type: 'none', msg: 'always' } as never)
        await settle()
        expect(answers).toEqual([false])
    })
})
