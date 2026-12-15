// @vitest-environment jsdom

/**
 * The one-time module-manager import offer on the Modules page. The component is mounted for real over the offer seam
 * (`moduleManagerOfferState`, `importModuleManager`, `dismiss`): the offer is hidden when the seam says so, states the counts
 * it is given, hides again while an import runs, runs the module-manager import alone on Import and records `dismissed`
 * for the module-manager source only on Not now. The hosting tests mount the real `ModuleSettings.svelte` and check that
 * the offer renders only when the host passes `importOffer`.
 *
 * MOCKED: the offer and run cores (their own suites cover the counts, the lock and the import), the alert, platform and
 * file collaborators of the Modules page, and the module menu. A pass says nothing about a real import.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ModuleManagerOffer } from 'src/ts/pluginImport/offer'
import type { RisuModule } from 'src/ts/process/modules'

//#region module mocks

const mocks = vi.hoisted(() => ({
    offerState: vi.fn(async (_running: boolean): Promise<unknown> => 'hidden'),
    importRun: vi.fn(async (): Promise<{ status: string }> => ({ status: 'ran' })),
    dismiss: vi.fn(),
    running: vi.fn(() => false),
}))

vi.mock(import('src/ts/pluginImport/offer'), () => ({
    moduleManagerOfferState: mocks.offerState,
    importModuleManager: mocks.importRun,
    dismiss: mocks.dismiss,
}) as unknown as typeof import('src/ts/pluginImport/offer'))

vi.mock(import('src/ts/pluginImport/run'), () => ({
    pluginImportRunning: mocks.running,
}) as unknown as typeof import('src/ts/pluginImport/run'))

vi.mock('uuid', () => ({ v4: () => 'uuid' }))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertModuleSelect: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => '0'),
    alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() },
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    AssetSourceChangedError: class AssetSourceChangedError extends Error {},
    LocalWriter: class {},
    VirtualWriter: class {},
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(),
    forageStorage: {},
    getSaveMarkCount: () => 0,
    readImage: vi.fn(async () => undefined),
    saveAsset: vi.fn(async () => 'saved.png'),
    saveAssetFromPieces: vi.fn(async () => 'piece.png'),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/util'), () => ({
    checkPersonaBinded: vi.fn(() => null),
    selectFileByDom: vi.fn(async () => []),
    sleep: vi.fn(async () => undefined),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/process/lorebook.svelte'), () => ({
    convertExternalLorebook: vi.fn(),
}) as unknown as typeof import('src/ts/process/lorebook.svelte'))

vi.mock(import('src/ts/media'), () => ({
    compressImage: vi.fn(async (data: Uint8Array) => data),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/rpack/rpack_js'), () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => data),
    decodeRPack: vi.fn(async (data: Uint8Array) => data),
}) as unknown as typeof import('src/ts/rpack/rpack_js'))

vi.mock(import('src/ts/characterCards'), () => ({
    exportCharacterCard: vi.fn(),
    importCharacterFile: vi.fn(async () => ({ kind: 'declined' })),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/process/mcp/mcp'), () => ({
    importMCPModule: vi.fn(),
}) as unknown as typeof import('src/ts/process/mcp/mcp'))

vi.mock(import('src/ts/gui/tooltip'), () => ({
    tooltip: () => ({}),
}) as unknown as typeof import('src/ts/gui/tooltip'))

vi.mock('src/lib/Setting/Pages/Module/ModuleMenu.svelte', () => ({ default: () => {} }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        selIdState: { selId: 0 },
        ReloadGUIPointer: writable(0),
        HideIconStore: { set: vi.fn() },
        moduleBackgroundEmbedding: { set: vi.fn() },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        getCurrentCharacter: vi.fn(() => DBState.db.characters[0]),
        getCurrentChat: vi.fn(() => null),
        getDatabase: vi.fn(() => DBState.db),
        setCurrentCharacter: vi.fn(),
        setDatabase: vi.fn(),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

//#endregion

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import ModuleImportOffer from './ModuleImportOffer.svelte'
import ModuleSettings from './ModuleSettings.svelte'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function settle(): Promise<void> {
    await sleep(20)
    flushSync()
}

const OFFER: ModuleManagerOffer = { presets: 3, sets: 2, modules: 4, folderOwners: 1 }

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

function render(component: typeof ModuleImportOffer | typeof ModuleSettings, props: Record<string, unknown> = {}): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(component as never, { target, props }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

const part = <T extends HTMLElement = HTMLElement>(root: HTMLElement, name: string) => root.querySelector<T>(`[data-part="${name}"]`)
const banner = (target: HTMLElement) => part(target, 'settings-modules-offer')

beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockClear()
    mocks.offerState.mockImplementation(async () => 'hidden')
    mocks.importRun.mockImplementation(async () => ({ status: 'ran' }))
    mocks.running.mockImplementation(() => false)
    DBState.db = {
        modules: [{ name: 'Mod A', description: '', id: 'A' } as RisuModule],
        enabledModules: [],
        moduleIntergration: '',
        characters: [],
    } as unknown as Database
})

afterEach(async () => {
    for (const entry of mounted) {
        await unmount(entry.app as never)
        entry.target.remove()
    }
    mounted = []
})

describe('the module-manager import offer', () => {
    test('behaviour: no banner when the offer is hidden', async () => {
        const target = render(ModuleImportOffer)
        await settle()
        expect(mocks.offerState).toHaveBeenCalled()
        expect(banner(target)).toBeNull()
    })

    test('behaviour: the banner states the counts it was given and carries labelled Import and Not now buttons', async () => {
        mocks.offerState.mockImplementation(async () => OFFER)
        const target = render(ModuleImportOffer)
        await settle()

        expect(banner(target)!.textContent).toContain(language.pluginImportOfferModuleManager(3, 2, 4, 1))
        expect(banner(target)!.getAttribute('role')).toBe('group')
        expect(banner(target)!.getAttribute('aria-label')).toBeTruthy()
        expect(part(target, 'settings-modules-offer-import')!.textContent).toBe(language.pluginImportOfferImport)
        expect(part(target, 'settings-modules-offer-dismiss')!.textContent).toBe(language.pluginImportOfferNotNow)
    })

    test('behaviour: the run lock is handed to the offer state, so a running import shows no banner', async () => {
        mocks.running.mockImplementation(() => true)
        mocks.offerState.mockImplementation(async (running) => running ? 'hidden' : OFFER)
        const target = render(ModuleImportOffer)
        await settle()

        expect(mocks.offerState).toHaveBeenCalledWith(true)
        expect(banner(target)).toBeNull()
    })

    test('behaviour: Import runs the module-manager import once, locks both buttons meanwhile and asks the offer again', async () => {
        mocks.offerState.mockImplementation(async () => OFFER)
        let release: () => void = () => {}
        mocks.importRun.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ status: 'ran' }) }))
        const target = render(ModuleImportOffer)
        await settle()
        const asked = mocks.offerState.mock.calls.length

        part<HTMLButtonElement>(target, 'settings-modules-offer-import')!.click()
        await settle()
        expect(mocks.importRun).toHaveBeenCalledTimes(1)
        expect(part<HTMLButtonElement>(target, 'settings-modules-offer-import')!.disabled).toBe(true)
        expect(part<HTMLButtonElement>(target, 'settings-modules-offer-dismiss')!.disabled).toBe(true)

        mocks.offerState.mockImplementation(async () => 'hidden')
        release()
        await settle()
        expect(mocks.offerState.mock.calls.length).toBeGreaterThan(asked)
        expect(banner(target)).toBeNull()
        expect(mocks.dismiss).not.toHaveBeenCalled()
    })

    test('behaviour: Not now records the dismissal for the moduleManager source only and hides the banner', async () => {
        mocks.offerState.mockImplementation(async () => mocks.dismiss.mock.calls.length > 0 ? 'hidden' : OFFER)
        const target = render(ModuleImportOffer)
        await settle()

        part<HTMLButtonElement>(target, 'settings-modules-offer-dismiss')!.click()
        await settle()

        expect(mocks.dismiss).toHaveBeenCalledTimes(1)
        expect(mocks.dismiss).toHaveBeenCalledWith('moduleManager')
        expect(mocks.importRun).not.toHaveBeenCalled()
        expect(banner(target)).toBeNull()
    })

    test('behaviour: an offer core that throws shows no banner and breaks nothing', async () => {
        mocks.offerState.mockImplementation(async () => { throw new Error('core failed') })
        const target = render(ModuleImportOffer)
        await settle()
        expect(banner(target)).toBeNull()
    })
})

describe('the offer on the Modules page', () => {
    test('behaviour: the page shows the offer only when the host passes importOffer', async () => {
        mocks.offerState.mockImplementation(async () => OFFER)

        const without = render(ModuleSettings)
        await settle()
        expect(banner(without)).toBeNull()
        expect(without.textContent).toContain('Mod A')

        const withOffer = render(ModuleSettings, { importOffer: true })
        await settle()
        expect(banner(withOffer)).not.toBeNull()
        expect(withOffer.textContent).toContain('Mod A')
    })
})
