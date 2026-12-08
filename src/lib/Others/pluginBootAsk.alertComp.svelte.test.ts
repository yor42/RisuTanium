// @vitest-environment jsdom

/**
 * The buttons of the question after a crash while plugins were loading (#1588), rendered by the REAL
 * `AlertComp.svelte` over the real `pluginBootAsk.ts`: a plugin name with pipes or markup yields exactly the two
 * buttons "Turn off" and "Keep on" and a message that is text, not markup. Svelte interpolates the message as text, so
 * this is not a sanitizer test. The module mocks are those of `AlertComp.valueNames.svelte.test.ts`; the store is a fake.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
const h = vi.hoisted(() => ({ names: [] as string[] }))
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


//#endregion

vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => ({
        capabilities: { conditionalWrites: false },
        read: async () => ({ bytes: new TextEncoder().encode(JSON.stringify({ v: 1, loading: h.names })), version: null }),
    }),
    getAppStoreKind: async () => 'tauri',
}))

import { alertStore, DBState } from '../../ts/stores.svelte'
import { language } from 'src/lang'
import { resetAlertPromptsForTests } from '../../ts/alertPrompts'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../ts/storage/pageStorageMode'
import { askAboutPluginsFromLastStart } from '../../ts/plugins/pluginBootAsk'
import AlertComp from './AlertComp.svelte'

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountAlertComp(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(AlertComp, { target, props: {} }))
    return target
}

afterEach(async () => {
    const instances = mountedInstances.splice(0)
    for (const instance of instances) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    resetAlertPromptsForTests()
    resetPageStorageModeForTests()
    alertStore.set({ type: 'none', msg: '' } as never)
})

/** Shows the question for one enabled V3 plugin of this name, renders it, and returns the target and the pending ask. */
async function showQuestion(name: string) {
    h.names = [name]
    DBState.db = { plugins: [{ name, version: '3.0', enabled: true }] } as unknown as Database
    setPageStorageMode({ kind: 'store2' })
    const asking = askAboutPluginsFromLastStart()
    const target = mountAlertComp()
    await vi.waitFor(() => {
        flushSync()
        expect(target.querySelector('[data-part="pattern-alert-choices"]')).not.toBeNull()
    })
    return { target, asking }
}

const buttons = (target: HTMLElement) => Array.from(target.querySelectorAll('[data-part="pattern-alert-choices"] button')).map((b) => b.textContent)

describe('the question after a crash, rendered', () => {
    test('R-render1: a name with a double pipe gives exactly two buttons and the name stays in the message', async () => {
        const { target, asking } = await showQuestion('x||y')

        expect(buttons(target)).toEqual(['Turn off', 'Keep on'])
        expect(target.querySelector('[data-part="pattern-alert-message"]')?.textContent).toContain('x| | y')

        await new Promise((resolve) => setTimeout(resolve, 500))
        ;(target.querySelectorAll('[data-part="pattern-alert-choices"] button')[1] as HTMLElement).click()
        await asking
    })

    test('R-render2: a name with markup is shown as text and adds no element', async () => {
        const { target, asking } = await showQuestion('<b>z</b>')

        expect(buttons(target)).toEqual(['Turn off', 'Keep on'])
        const message = target.querySelector('[data-part="pattern-alert-message"]')
        expect(message?.querySelector('b')).toBeNull()
        expect(message?.textContent).toContain('<b>z</b>')

        await new Promise((resolve) => setTimeout(resolve, 500))
        ;(target.querySelectorAll('[data-part="pattern-alert-choices"] button')[1] as HTMLElement).click()
        await asking
    })

    test('R-render3: a pipe at the end of the filled text cannot join the separator', async () => {
        const original = language.pluginsPage.bootLoadAskOne
        language.pluginsPage.bootLoadAskOne = 'Closed: {name}'
        try {
            const { target, asking } = await showQuestion('a|')

            expect(buttons(target)).toEqual(['Turn off', 'Keep on'])

            await new Promise((resolve) => setTimeout(resolve, 500))
            ;(target.querySelectorAll('[data-part="pattern-alert-choices"] button')[1] as HTMLElement).click()
            await asking
        } finally {
            language.pluginsPage.bootLoadAskOne = original
        }
    })
})