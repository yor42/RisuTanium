// @vitest-environment jsdom

/**
 * The tool and program sections of the shell Advanced page (legacy index 6): when each shows, and that the Settings
 * search finds it and lands on it, through the real shell, page and section components.
 *
 * MOCKED: the search test's set, plus the platform and Utility answers and each section's stored lists. The profile
 * is built through the real `setDatabase` (MC-329).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

const h = vi.hoisted(() => ({
    isTauri: false,
    isNodeServer: false,
    desktop: false,
    utility: true,
    programs: 'absent' as 'on' | 'off' | 'absent',
}))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return h.isTauri },
    get isNodeServer() { return h.isNodeServer },
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...await importOriginal(),
    isDesktopTransport: () => h.desktop,
}))
vi.mock(import('src/ts/process/utility/utilityAvailable'), async (importOriginal) => ({
    ...await importOriginal(),
    utilityAllowedIn: (mode) => mode.kind === 'store2' && h.utility,
}))
vi.mock(import('src/ts/process/mcp/nodePrograms'), async (importOriginal) => ({
    ...await importOriginal(),
    isNodeProgramsPage: () => h.isNodeServer,
    nodeProgramState: async () => h.programs,
    nodeListOwnPrograms: async () => ({ state: 'loaded' as const, programs: [] }),
}))
vi.mock(import('src/ts/process/mcp/ownPrograms'), async (importOriginal) => ({
    ...await importOriginal(),
    listOwnPrograms: async () => ({ state: 'loaded' as const, programs: [] }),
}))
vi.mock(import('src/ts/process/mcp/toolGrants'), async (importOriginal) => ({
    ...await importOriginal(),
    listToolGrants: async () => [],
}))
vi.mock(import('src/ts/process/mcp/folder/folderTier'), async (importOriginal) => ({
    ...await importOriginal(),
    readFolderChangeLimit: async () => 20,
}))
vi.mock(import('src/ts/process/mcp/folder/folderDeleteSwitch'), async (importOriginal) => ({
    ...await importOriginal(),
    readFolderDeleteSwitch: async () => null,
}))
vi.mock(import('src/ts/process/mcp/stdioApprovalList'), async (importOriginal) => ({
    ...await importOriginal(),
    listRememberedPrograms: async () => ({ mode: 'loaded' as const, groups: [] }),
}))
vi.mock(import('src/ts/process/mcp/toolAudit'), async (importOriginal) => ({
    ...await importOriginal(),
    listAudit: async () => [],
    auditClearAllowed: async () => true,
}))
vi.mock(import('src/ts/network/privateNetworkConsent'), async (importOriginal) => ({
    ...await importOriginal(),
    getAllowPrivate: async () => false,
}))

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    decryptBuffer: vi.fn(async (d: unknown) => d),
    encryptBuffer: vi.fn(async (d: unknown) => d),
    selectSingleFile: vi.fn(async () => null),
    BufferToText: (buf: Uint8Array) => new TextDecoder().decode(buf),
    changeFullscreen: vi.fn(),
    sleep: vi.fn(async () => {}),
    selectFileByDom: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertError: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    createHypaV3Preset: vi.fn((name: string, settings: unknown) => ({ name, settings })),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))

vi.mock(import('src/ts/translator/presets'), () => ({
    normalizeTranslatorPresetState: vi.fn(),
}) as unknown as typeof import('src/ts/translator/presets'))

vi.mock(import('src/ts/polyfill'), () => ({
    safeStructuredClone: vi.fn((v: unknown) => JSON.parse(JSON.stringify(v))),
}) as unknown as typeof import('src/ts/polyfill'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(async () => {}),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    BaseDirectory: { AppData: 0 },
}))

vi.mock('src/ts/rpack/rpack_js.js', () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => data),
    decodeRPack: vi.fn(async (data: Uint8Array) => data),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    const menu = $state([] as unknown[])
    return {
        DBState: state,
        additionalSettingsMenu: menu,
        easyPanelStore: { open: false },
        SettingsMenuIndex: writable(-1),
        CustomGUISettingMenuStore: writable(false),
        CustomCSSStore: writable(''),
        SafeModeStore: writable(false),
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('../../ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('../../ts/lite', () => ({ isLite: writable(false) }))
vi.mock('../Setting/Settings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/UserSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/BotSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/OtherBotSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/PluginSettings.svelte', () => ({ default: () => {} }))
vi.mock('./PluginsShellPage.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/AdvancedSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/LanguageSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/AccessibilitySettings.svelte', () => ({ default: () => {} }))
vi.mock('./PersonasShellPage.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/Module/ModuleSettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/Pages/HotkeySettings.svelte', () => ({ default: () => {} }))
vi.mock('../Setting/SettingsLegalLinks.svelte', () => ({ default: () => {} }))
vi.mock('../Others/PluginDefinedIcon.svelte', () => ({ default: () => {} }))

//#endregion

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setDatabase, type Database } from 'src/ts/storage/database.svelte'
import { DBState, SettingsMenuIndex, settingsOpen } from 'src/ts/stores.svelte'
import { resetSearch } from '../../ts/settingsShell/settingsSearchState.svelte'
import { setSettingsShellEnabled } from '../../ts/settingsShell/settingsShellSwitch.svelte'
import Host from './SettingsShell.testHost.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 12; round++) {
        flushSync()
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

async function openAdvanced(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(Host, { target }))
    flushSync()
    settingsOpen.set(true)
    SettingsMenuIndex.set(6)
    await settle()
    return target
}

async function search(target: HTMLElement, query: string): Promise<string[]> {
    const input = target.querySelector<HTMLInputElement>('[data-part="settings-search-input"]')!
    input.value = query
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    return results(target).map((el) => el.dataset.result!)
}

function results(target: HTMLElement): HTMLElement[] {
    return [...target.querySelectorAll<HTMLElement>('[data-part="settings-search-result"]')]
}

function row(target: HTMLElement, id: string): HTMLElement | null {
    return target.querySelector<HTMLElement>(`[data-setting-row="${id}"]`)
}

const testId = (target: HTMLElement, id: string) => target.querySelector(`[data-testid="${id}"]`)
const toolsSection = (target: HTMLElement) => target.querySelector('[data-section="adv.tools"]')

const UTILITY_SECTIONS = ['tool-grants', 'remembered-programs', 'tool-audit']

const SECTIONS = [
    { id: 'adv.toolGrants', testid: 'tool-grants', heading: () => language.utility.toolGrants.heading },
    { id: 'adv.ownPrograms', testid: 'own-programs', heading: () => language.utility.ownPrograms.heading },
    { id: 'adv.rememberedPrograms', testid: 'remembered-programs', heading: () => language.utility.rememberedPrograms.heading },
    { id: 'adv.toolAudit', testid: 'tool-audit', heading: () => language.utility.toolAudit.heading },
]

function desktopApp(): void {
    h.isTauri = true
    h.desktop = true
}

beforeEach(() => {
    localStorage.clear()
    Object.assign(h, { isTauri: false, isNodeServer: false, desktop: false, utility: true, programs: 'absent' })
    setSettingsShellEnabled(true)
    const profile = { pluginCustomStorage: {} } as Database
    setDatabase(profile)
    DBState.db = profile
    setPageStorageMode({ kind: 'store2' } as Parameters<typeof setPageStorageMode>[0])
    Element.prototype.scrollIntoView = vi.fn()
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
    resetSearch()
    resetPageStorageModeForTests()
    settingsOpen.set(false)
    SettingsMenuIndex.set(-1)
})

describe('which sections the page shows', () => {
    test('the desktop app shows all four', async () => {
        desktopApp()
        const target = await openAdvanced()
        for (const section of SECTIONS) expect(testId(target, section.testid), section.testid).not.toBeNull()
    })

    test('the Utility sections follow the page storage mode after mount', async () => {
        resetPageStorageModeForTests()
        const target = await openAdvanced()
        expect(toolsSection(target)).toBeNull()
        setPageStorageMode({ kind: 'store2' } as Parameters<typeof setPageStorageMode>[0])
        await settle()
        for (const id of UTILITY_SECTIONS) expect(testId(target, id), id).not.toBeNull()
        expect(testId(target, 'own-programs')).toBeNull()
    })

    test('a page with no Utility, no desktop app and no server shows none and no heading', async () => {
        h.utility = false
        const target = await openAdvanced()
        expect(toolsSection(target)).toBeNull()
        for (const section of SECTIONS) expect(testId(target, section.testid), section.testid).toBeNull()
    })

    test('a server page without Utility shows Own programs only, while the server offers it', async () => {
        h.utility = false
        h.isNodeServer = true
        h.programs = 'on'
        const target = await openAdvanced()
        expect(testId(target, 'own-programs')).not.toBeNull()
        for (const id of UTILITY_SECTIONS) expect(testId(target, id), id).toBeNull()
    })

    test('a server with programs off shows no Own programs', async () => {
        h.isNodeServer = true
        h.programs = 'off'
        const target = await openAdvanced()
        expect(testId(target, 'own-programs')).toBeNull()
        for (const id of UTILITY_SECTIONS) expect(testId(target, id), id).not.toBeNull()
    })
})

describe('search', () => {
    test.each(SECTIONS)('finds $id by its heading and lands on it', async ({ id, testid, heading }) => {
        desktopApp()
        const target = await openAdvanced()
        SettingsMenuIndex.set(3)
        await settle()
        expect(await search(target, heading())).toContain(id)
        results(target).find((el) => el.dataset.result === id)!.click()
        await settle()
        expect(row(target, id)?.getAttribute('data-arrived')).toBe('true')
        expect(row(target, id)?.querySelector(`[data-testid="${testid}"]`)).not.toBeNull()
    })

    test('leaves out the sections the page does not show', async () => {
        h.utility = false
        const target = await openAdvanced()
        for (const section of SECTIONS) expect(await search(target, section.heading()), section.id).not.toContain(section.id)
    })

    test.each([['on', true], ['off', false]] as const)('on a server with programs %s, Own programs is found: %s', async (programs, found) => {
        h.isNodeServer = true
        h.programs = programs
        const target = await openAdvanced()
        const ids = await search(target, language.utility.ownPrograms.heading)
        expect(ids.includes('adv.ownPrograms')).toBe(found)
    })

    test('finds the private network switch in the apps only', async () => {
        const web = await openAdvanced()
        expect(await search(web, language.allowPrivateNetworkNative)).not.toContain('adv.privateNetwork')
        resetSearch()
        // A server page shows the row, but only its warning: there is no switch to land on.
        h.isNodeServer = true
        expect(await search(web, language.allowPrivateNetworkNative)).not.toContain('adv.privateNetwork')
        resetSearch()
        h.isNodeServer = false
        h.isTauri = true
        expect(await search(web, language.allowPrivateNetworkNative)).toContain('adv.privateNetwork')
    })
})
