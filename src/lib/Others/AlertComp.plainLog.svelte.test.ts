// @vitest-environment jsdom

/**
 * A `plain` markdown alert (the request-log viewer) shows its message as literal text: no markdown pass, no HTML,
 * no chat rewrites. Fixtures are the real `AlertComp` and the real alert store shape; the module mocks follow
 * `AlertComp.proseTone.svelte.test.ts`. MOCKED: `ParseMarkdown` is a spy that would turn the message into an
 * element, so a test that reaches it shows markup; the system bars; the database and stores.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'

//#region module mocks

const parseSpy = vi.hoisted(() => vi.fn(async (msg: string) => `<img src=x data-parsed>${msg}`))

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
        selectedCharID: writable(-1),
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
        CustomCSSStore: writable(''),
        SafeModeStore: writable(false),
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

vi.mock(import('src/ts/gui/systemBars'), () => ({
    syncSystemBars: vi.fn(),
}) as unknown as typeof import('src/ts/gui/systemBars'))

vi.mock(import('../../ts/parser/parser.svelte'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        ParseMarkdown: parseSpy,
    }
})

//#endregion

import { alertStore } from '../../ts/stores.svelte'
import AlertComp from './AlertComp.svelte'

const mounted: { target: HTMLElement, instance: unknown }[] = []

const HOSTILE = [
    '```json',
    '<img src=https://a.invalid/x onerror=alert(1)>',
    '<pre-hljs-placeholder lang="js">x</pre-hljs-placeholder>',
    '<Thoughts>t</Thoughts> **bold** # heading',
    '```',
].join('\n')

async function show(data: Record<string, unknown>): Promise<HTMLElement> {
    alertStore.set(data as never)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(AlertComp, { target, props: {} })
    mounted.push({ target, instance })
    flushSync()
    await tick()
    await tick()
    return target
}

afterEach(async () => {
    for (const { target, instance } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    parseSpy.mockClear()
    alertStore.set({ type: 'none', msg: '' } as never)
})

describe('a plain markdown alert', () => {
    test('P3 reproducer: hostile log text shows literally and the parser never runs', async () => {
        const target = await show({ type: 'markdown', msg: HOSTILE, plain: true })
        const pre = target.querySelector<HTMLElement>('pre[data-part="alert-plain"]')
        expect(pre, 'the literal block').not.toBeNull()
        expect(pre!.textContent).toBe(HOSTILE)
        expect(pre!.children.length).toBe(0)
        expect(target.querySelector('img')).toBeNull()
        expect(parseSpy).not.toHaveBeenCalled()
    })

    test('P4 guard (passes before and after): a markdown alert without the flag still goes through the parser', async () => {
        const target = await show({ type: 'markdown', msg: 'hello' })
        expect(parseSpy).toHaveBeenCalledWith('hello')
        expect(target.querySelector('pre[data-part="alert-plain"]')).toBeNull()
    })
})
