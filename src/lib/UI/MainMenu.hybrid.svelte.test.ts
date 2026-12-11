// @vitest-environment jsdom

/**
 * The Home menu keeps no Hybrid row (the pill switches to the Hybrid Home instead). RR = regression reproducer (red on the
 * pre-change base: it renders `hybrid-card` when the toggle is on and Utility is available), CG = compatibility guard (the
 * Utility row is unchanged).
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

describe('T33: the Home menu has no Hybrid row; the Utility row shows iff Utility is available', () => {
    for (const [name, toggle, desktop] of [
        ['toggle on, Utility available', IN, true],
        ['toggle off, Utility available', OUT, true],
        ['toggle on, Utility unavailable', IN, false],
        ['toggle off, Utility unavailable', OUT, false],
    ] as const) {
        // RR for the Hybrid half (the base renders `hybrid-card` when the toggle is on and Utility is available); CG for the Utility row.
        test(`${name}: no Hybrid row, Utility row ${desktop}`, () => {
            h.desktop = desktop
            seed(toggle)
            const root = openMenu()

            expect(card(root, 'hybrid-card')).toBeNull()
            expect(card(root, 'utility-card') !== null).toBe(desktop)
        })
    }

    test('RR: no Hybrid row appears or reappears when the page mode changes after mount; the Utility row follows it', () => {
        resetPageStorageModeForTests()
        const root = openMenu()
        expect(card(root, 'hybrid-card')).toBeNull()
        expect(card(root, 'utility-card')).toBeNull()

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(card(root, 'hybrid-card')).toBeNull()
        expect(card(root, 'utility-card')).not.toBeNull()

        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'manifest' } as never)
        flushSync()
        expect(card(root, 'hybrid-card')).toBeNull()
        expect(card(root, 'utility-card')).toBeNull()
    })

    test('CG: tapping the Utility row opens Utility and leaves the mode alone', () => {
        const root = openMenu()

        card(root, 'utility-card')!.click()

        expect(get(utilityOpen)).toBe(true)
        expect(getUtilityMode()).toBe('utility')
    })

    test('CG: the Utility row carries its name, and the Hybrid name is not on the menu', () => {
        const root = openMenu()
        const row = card(root, 'utility-card')!
        // Only the menu cards are inspected, so Realm or Community text cannot satisfy or break the absence check.
        const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-testid$="-card"]'))

        expect(rows).toContain(row)
        for (const each of rows) {
            expect(each.textContent).not.toContain(language.settingsShellModesNameHybrid)
        }
        expect(row.textContent).toContain(language.homeLinkUtilityTitle)
        expect(row.classList.contains('min-h-11')).toBe(true)
    })
})
