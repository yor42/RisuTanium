// @vitest-environment happy-dom

/**
 * The input token breakdown in the Tokens tab of the generation info dialog (`alertRequestData` in `AlertComp.svelte`).
 * A message with a stored breakdown shows its Input tokens row as a button that unfolds one row per source, in a fixed
 * order and without zero entries; a message without one (an older reply, or an empty `{}`) keeps the plain row.
 *
 * Drives the REAL `AlertComp.svelte` over the real alert producer. The module mocks copy
 * `AlertComp.tools.svelte.test.ts`: none of it is exercised here, the component needs it to mount.
 * No sanitizer output is asserted, so the jsdom rule of MC-239 does not apply.
 */

import { flushSync, mount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'
import 'src/ts/polyfill'

//#region module mocks (see file header)

const { getFetchLogsSpy, getFetchDataSpy, aiLawAppliesSpy } = vi.hoisted(() => ({
    getFetchLogsSpy: vi.fn(() => [] as unknown[]),
    getFetchDataSpy: vi.fn(() => ({}) as unknown),
    aiLawAppliesSpy: vi.fn(() => false),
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
        CustomCSSStore: { subscribe: vi.fn(), set: vi.fn() },
        SafeModeStore: { subscribe: vi.fn(), set: vi.fn() },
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

vi.mock(import('src/ts/tokenizer'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        tokenize: vi.fn(async () => 7),
    }
})

//#endregion

import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { language } from 'src/lang'
import { DBState } from '../../ts/stores.svelte'
import { alertRequestData } from '../../ts/alert'
import AlertComp from './AlertComp.svelte'

const mountedTargets: HTMLElement[] = []

function mountAlertComp(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mount(AlertComp, { target, props: {} })
    return target
}

async function settle(): Promise<void> {
    flushSync()
    await tickFake()
    flushSync()
    await Promise.resolve()
}

type GenInfo = Record<string, unknown>

const BASE_INFO: GenInfo = { inputTokens: 100, outputTokens: 30, maxContext: 8000, model: 'model-x', generationId: 'g' }

async function openRequestData(genInfo: GenInfo): Promise<HTMLElement> {
    vi.useFakeTimers()
    DBState.db = {
        characters: [{
            name: 'Alice', chaId: 'cha-a', type: 'character', image: '', chatPage: 0,
            chats: [{ message: [{ role: 'char', data: 'Generated text', chatId: 'chat-id-1', saying: 'Alice', time: 0 }] }],
            additionalAssets: [],
        }],
        modules: [], enabledModules: [], botPresets: [], botPresetsId: 0, hotkeys: [],
    } as unknown as Database
    const target = mountAlertComp()
    await settle()
    void alertRequestData({ genInfo, idx: 0 } as never)
    await settle()
    return target
}

const toggleOf = (target: HTMLElement): HTMLButtonElement | null => target.querySelector<HTMLButtonElement>('button[data-part="pattern-alert-breakdown-toggle"]')
const rowsOf = (target: HTMLElement): string[] =>
    Array.from(target.querySelectorAll('[data-part="pattern-alert-breakdown-row"]')).map((row) => row.textContent ?? '')

beforeEach(() => {
    getFetchLogsSpy.mockReturnValue([])
    getFetchDataSpy.mockReturnValue({})
})

afterEach(() => {
    for (const target of mountedTargets.splice(0)) {
        target.remove()
    }
    vi.useRealTimers()
})

describe('generation info: input token breakdown', () => {
    // Pre-fix: the Input tokens row is never a button.
    test('T19-R3 a stored breakdown makes Input tokens an unfold button, folded at first', async () => {
        const target = await openRequestData({ ...BASE_INFO, tokenBreakdown: { prompt: 60, chat: 40 } })
        const toggle = toggleOf(target)!
        expect(toggle).not.toBeNull()
        expect(toggle.getAttribute('aria-expanded')).toBe('false')
        expect(toggle.textContent).toContain(language.inputTokens)
        expect(rowsOf(target)).toEqual([])
        expect(target.querySelector('[data-part="pattern-alert-legend"]')!.textContent).toContain(`100 ${language.tokens}`)
    })

    test('T19-R3 unfolding lists one row per source in the fixed order and leaves out zero entries', async () => {
        const target = await openRequestData({
            ...BASE_INFO,
            tokenBreakdown: { other: 1, chat: 10, postEverything: 5, memory: 4, authorNote: 3, lorebook: 12, persona: 2, description: 20, prompt: 43 },
        })
        toggleOf(target)!.click()
        await settle()
        const toggle = toggleOf(target)!
        expect(toggle.getAttribute('aria-expanded')).toBe('true')
        expect(target.querySelector(`#${CSS.escape(toggle.getAttribute('aria-controls')!)}`)).not.toBeNull()
        expect(rowsOf(target)).toEqual([
            `${language.prompt}43 ${language.tokens}`,
            `${language.formating.description}20 ${language.tokens}`,
            `${language.formating.personaPrompt}2 ${language.tokens}`,
            `${language.formating.lorebook}12 ${language.tokens}`,
            `${language.formating.authorNote}3 ${language.tokens}`,
            `${language.tokenBreakdownMemory}4 ${language.tokens}`,
            `${language.Chat}10 ${language.tokens}`,
            `${language.formating.postEverything}5 ${language.tokens}`,
            `${language.tokenBreakdownOther}1 ${language.tokens}`,
        ])
        toggle.click()
        await settle()
        expect(rowsOf(target)).toEqual([])
    })

    test('T19-R3 an entry that is 0 is not listed', async () => {
        const target = await openRequestData({ ...BASE_INFO, tokenBreakdown: { prompt: 0, chat: 7 } })
        toggleOf(target)!.click()
        await settle()
        expect(rowsOf(target)).toEqual([`${language.Chat}7 ${language.tokens}`])
    })

    test('T19-R3 an older reply without a breakdown keeps the plain row', async () => {
        const target = await openRequestData(BASE_INFO)
        expect(toggleOf(target)).toBeNull()
        expect(target.querySelector('[data-part="pattern-alert-legend"]')!.textContent).toContain(language.inputTokens)
        expect(rowsOf(target)).toEqual([])
    })

    test('T19-R3 an empty or all-zero breakdown keeps the plain row', async () => {
        for (const tokenBreakdown of [{}, { prompt: 0 }]) {
            const target = await openRequestData({ ...BASE_INFO, tokenBreakdown })
            expect(toggleOf(target)).toBeNull()
        }
    })
})
