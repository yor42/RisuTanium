// @vitest-environment happy-dom

/**
 * `CharacterSimpleList.svelte` carries its own positioning context for the add button and a bottom
 * inset on the list scroller. The button is `absolute`; without a `relative` ancestor inside the
 * component it anchors to whatever positioned container the host happens to have, which on Home
 * is the landing scroller's corner and lands on the community rows of the side column.
 *
 * MOCKED: the module set of `CharacterSimpleList.unnamed.svelte.test.ts`. Nothing here writes to
 * storage. Tests are regression reproducers for the layout classes they name; class presence is
 * the only claim, the rendered position is covered by the PC screenshot pair of the ticket.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'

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

const { changeCharSpy } = vi.hoisted(() => ({
    changeCharSpy: vi.fn(),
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
        selectedCharID: writable(-1),
        CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }),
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
        changeChar: changeCharSpy,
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

import { changeLanguage } from 'src/lang'
import { DBState } from '../../ts/stores.svelte'
import CharacterSimpleList from './CharacterSimpleList.svelte'

function makeCharacter(chaId: string, name: string): Database['characters'][number] {
    return {
        chaId, name, type: 'character', image: '', creatorNotes: '', chatPage: 0, lastInteraction: 0,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    } as unknown as Database['characters'][number]
}

async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        flushSync()
        await Promise.resolve()
    }
    flushSync()
}

async function mountList(): Promise<{ target: HTMLElement; app: Record<string, unknown> }> {
    const characters = [makeCharacter('id0', 'Alice')]
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: characters.map((c) => c.chaId), characters, hideAllImages: false,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(CharacterSimpleList, { target, props: {} }) as Record<string, unknown>
    await settle()
    return { target, app }
}

afterEach(() => {
    changeLanguage('en')
})

describe('CharacterSimpleList add button placement', { timeout: 60_000 }, () => {
    test('regression reproducer: the add button sits inside a relative ancestor within the component', async () => {
        const { target, app } = await mountList()
        try {
            const button = target.querySelector('button[aria-label="Add Character"]')
            expect(button).not.toBeNull()
            const positioned = button!.parentElement
            expect(positioned && target.contains(positioned) && positioned !== target).toBe(true)
            expect(positioned!.classList.contains('relative')).toBe(true)
        } finally {
            await unmount(app as never)
            target.remove()
        }
    })

    test('regression reproducer: the list scroller carries a bottom inset that clears the button', async () => {
        const { target, app } = await mountList()
        try {
            const root = target.querySelector('button[aria-label="Add Character"]')!.parentElement!
            const scroller = root.firstElementChild as HTMLElement
            expect(scroller.classList.contains('pb-16')).toBe(true)
        } finally {
            await unmount(app as never)
            target.remove()
        }
    })
})
