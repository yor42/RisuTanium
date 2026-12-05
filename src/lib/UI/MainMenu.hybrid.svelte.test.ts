// @vitest-environment jsdom

/**
 * The Hybrid row of the Home menu (#1271 S2). RR = regression reproducer (red on the pre-change base by assertion: the
 * base has no `hybrid-card`), CG = compatibility guard (the Utility row is unchanged).
 *
 * REAL: `MainMenu.svelte`, the Hybrid entry, the conversation engine, the page-mode store. MOCKED: the desktop-transport
 * probe, the model request, the confirm dialog, `DBState` (a `$state` object), the hub fetch and the realm view.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({ desktop: true }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { hideRealm: true, realmDirectOpen: false, hideAllImages: false } as unknown as Database })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(async () => ({ ok: true, cards: [], additionalHTML: '' })),
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock('./Realm/RealmMain.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
vi.mock('./ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { getUtilityMode, newUtilityConversation, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import { utilityOpen } from '../Utility/utilityGate'
import MainMenu from './MainMenu.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function openMenu(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(MainMenu, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

type Toggle = { visibleModes: string[], hideUnusedModes: boolean }
const IN: Toggle = { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false }
const OUT: Toggle = { visibleModes: ['rp', 'utility'], hideUnusedModes: true }

function seed(toggle: Toggle) {
    DBState.db = { hideRealm: true, realmDirectOpen: false, hideAllImages: false, taskPresets: [], ...toggle } as never
}

const card = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)

beforeEach(async () => {
    h.desktop = true
    localStorage.setItem(UPSTREAM_AGREEMENT_KEY, 'accepted')
    resetUpstreamAgreementForTests()
    resetPageStorageModeForTests()
    seed(IN)
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilityOpen.set(false)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    utilityConversation.mode = 'utility'
    utilityOpen.set(false)
    localStorage.removeItem(UPSTREAM_AGREEMENT_KEY)
    resetUpstreamAgreementForTests()
    resetPageStorageModeForTests()
})

describe('U10 (RR): the Hybrid row shows iff the Hybrid toggle is on and Utility is available', () => {
    for (const [name, toggle, desktop, hybridShown] of [
        ['toggle on, Utility available', IN, true, true],
        ['toggle off, Utility available', OUT, true, false],
        ['toggle on, Utility unavailable', IN, false, false],
        ['toggle off, Utility unavailable', OUT, false, false],
    ] as const) {
        test(`${name}: Hybrid row ${hybridShown}, Utility row ${desktop} (CG for the Utility row)`, () => {
            h.desktop = desktop
            seed(toggle)
            const root = openMenu()

            expect(card(root, 'hybrid-card') !== null).toBe(hybridShown)
            expect(card(root, 'utility-card') !== null).toBe(desktop)
        })
    }

    test('RR: the row carries the Hybrid name and the ruled description', () => {
        const row = card(openMenu(), 'hybrid-card')!

        expect(row.textContent).toContain(language.settingsShellModesNameHybrid)
        expect(row.textContent).toContain(language.settingsShellModesDescHybrid)
        expect(row.classList.contains('min-h-11')).toBe(true)
    })

    test('RR: the row follows the page mode after mount, like the Utility row', () => {
        resetPageStorageModeForTests()
        const root = openMenu()
        expect(card(root, 'hybrid-card')).toBeNull()

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(card(root, 'hybrid-card')).not.toBeNull()

        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'manifest' } as never)
        flushSync()
        expect(card(root, 'hybrid-card')).toBeNull()
    })

    test('RR: tapping the row opens the Utility screen in Hybrid', async () => {
        const root = openMenu()

        card(root, 'hybrid-card')!.click()
        await vi.waitFor(() => expect(get(utilityOpen)).toBe(true))

        expect(getUtilityMode()).toBe('hybrid')
    })

    test('CG: tapping the Utility row still opens Utility and leaves the mode alone', () => {
        const root = openMenu()

        card(root, 'utility-card')!.click()

        expect(get(utilityOpen)).toBe(true)
        expect(getUtilityMode()).toBe('utility')
    })
})
