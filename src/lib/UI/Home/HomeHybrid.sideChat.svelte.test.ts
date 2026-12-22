// @vitest-environment jsdom

/**
 * The Hybrid Home's general side-chat button (#2647 stage A): it shows only while the Iris setting is on and opens the
 * general side chat. REAL: `HomeShell` and the Hybrid Home. MOCKED: the stores module (reduced), the library and Realm
 * components, the desktop transport flag and the side-chat entry (a spy), as in `HomeShell.hybrid.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { closeManager } from 'src/ts/manager/managerOpen'

vi.mock('src/ts/util', () => ({ selectFileByDom: vi.fn(async () => null) }))
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'

const h = vi.hoisted(() => ({
    desktop: true,
    general: vi.fn(async () => 'opened' as 'opened' | 'declined' | 'refused'),
}))

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/lib/SideChat/sideChatEntry', () => ({ openGeneralSideChat: h.general }))
vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(() => new Promise(() => {})),
    importCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock('src/ts/characters', () => ({
    createNewCharacter: vi.fn(),
    changeChar: vi.fn(),
    getCharImage: vi.fn(async () => ''),
    archivedMemberIds: () => [],
    changeCharGeneration: () => 0,
    supersedeChangeChar: vi.fn(),
}))
vi.mock('src/ts/characterPick', () => ({ changeCharOrAlert: vi.fn(async () => 'selected') }))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: {
            hideRealm: false,
            realmDirectOpen: false,
            hideAllImages: false,
            characters: [],
            username: 'User',
            personas: [],
            selectedPersona: 0,
        } as unknown as Record<string, unknown>,
    })
    return {
        DBState: state,
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
        SettingsMenuIndex: writable(-1),
        settingsOpen: writable(false),
        sideBarStore: writable(false),
        selectedCharID: writable(-1),
        PlaygroundStore: writable(0),
        additionalHamburgerMenu: [],
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertConfirm: vi.fn(async () => true) }))
vi.mock('../Realm/RealmMain.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
vi.mock('./HomeLibrary.svelte', () => ({ default: () => {} }))

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, PlaygroundStore } from 'src/ts/stores.svelte'
import HomeShell from './HomeShell.svelte'
import { showHomeLanding, startHomeView } from './homeView.svelte'
import { homeMode } from './homeMode.svelte'

const instances: unknown[] = []

function mountHome(irisEnabled: boolean | undefined): HTMLElement {
    h.desktop = true
    setPageStorageMode({ kind: 'store2' })
    DBState.db = { ...DBState.db, lastHomeMode: 'hybrid', irisEnabled } as typeof DBState.db
    const target = document.createElement('div')
    document.body.appendChild(target)
    instances.push(mount(HomeShell, { target }))
    flushSync()
    return target
}

const button = (root: ParentNode) => root.querySelector<HTMLButtonElement>('[data-testid="hybrid-home-side-chat"]')

beforeEach(() => {
    h.general.mockReset().mockResolvedValue('opened')
    homeMode.selected = undefined
    localStorage.setItem(UPSTREAM_AGREEMENT_KEY, 'accepted')
    resetUpstreamAgreementForTests()
    resetBackHandlersForTests()
    showHomeLanding()
    PlaygroundStore.set(0)
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 0))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.stubGlobal('requestIdleCallback', vi.fn(() => 7))
    vi.stubGlobal('cancelIdleCallback', vi.fn())
})

afterEach(async () => {
    closeManager()
    for (const instance of instances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetBackHandlersForTests()
    showHomeLanding()
    startHomeView()
    vi.unstubAllGlobals()
    resetPageStorageModeForTests()
    localStorage.removeItem(UPSTREAM_AGREEMENT_KEY)
    resetUpstreamAgreementForTests()
})

describe('T21: the general side-chat button on the Hybrid Home', () => {
    test('shows only while the Iris setting is on', () => {
        expect(button(mountHome(undefined))).toBeNull()
        expect(button(mountHome(false))).toBeNull()
        const root = mountHome(true)
        expect(button(root)).not.toBeNull()
        expect(button(root)!.textContent).toContain(language.utility.sideChatGeneralTitle)
    })

    test('a tap opens the general side chat', async () => {
        const root = mountHome(true)

        button(root)!.click()

        await vi.waitFor(() => expect(h.general).toHaveBeenCalledTimes(1))
    })
})
