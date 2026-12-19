// @vitest-environment jsdom
/**
 * #654 K1 J2a (MC-5114): every element a Settings shell page or shared form control draws with a scheme utility has a
 * host ancestor-or-self (`[data-settings-scheme-host]` or `theme-pack-row`) inside the shell, and no host carries a
 * scheme `bg-*` other than `bg-transparent`, so the host's unlayered background never replaces a control's own fill.
 * Each state that draws a scheme utility asserts it was reached and that at least one element matched, so an empty mount cannot pass.
 * `settings-view` is a host only for the legacy views, never for a native page, so the census cannot pass through it.
 * The census reads class attributes only: scheme colours drawn from a component `<style>` block (`var(--color-*)`) are not seen,
 * so such a component outside a registry row would pass unhosted.
 *
 * MOCKED: `stores.svelte`, the platform, the alert, toast and plugin runtime modules, the persona file helpers and the
 * legacy pages, which draw one scheme-class element each. The shell pages and the shared controls are real.
 */
import path from 'node:path'
import { createRawSnippet, flushSync, mount, tick, unmount, type Component } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const plat = vi.hoisted(() => ({ tauri: false }))
const legacyStub = vi.hoisted(() => (anchor: Comment) => {
    const el = document.createElement('div')
    el.className = 'text-textcolor'
    el.setAttribute('data-test-legacy', '')
    anchor.before(el)
})

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return plat.tauri },
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
    setAllowPrivate: vi.fn(async () => ({ persisted: true })),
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
    alertConfirm: vi.fn(async () => true),
    alertSelect: vi.fn(async () => '0'),
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/gui/animation'), () => ({ updateAnimationSpeed: vi.fn() }) as unknown as typeof import('src/ts/gui/animation'))
vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    createHypaV3Preset: vi.fn((name: string, settings: unknown) => ({ name, settings })),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))
vi.mock(import('src/ts/translator/presets'), () => ({ normalizeTranslatorPresetState: vi.fn() }) as unknown as typeof import('src/ts/translator/presets'))
vi.mock(import('src/ts/polyfill'), () => ({
    safeStructuredClone: vi.fn((v: unknown) => JSON.parse(JSON.stringify(v))),
}) as unknown as typeof import('src/ts/polyfill'))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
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
        settingsOpen: writable(true),
        alertStore: writable({ type: 'none', msg: '' }),
        hotReloading: [] as string[],
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('../../../ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('../../../ts/lite', () => ({ isLite: writable(false) }))
vi.mock('../../../ts/toast/toastHost.svelte', () => ({ postToast: vi.fn(), postUndoToast: vi.fn() }))
vi.mock('../../../ts/plugins/plugins.svelte', () => ({
    importPlugin: vi.fn(),
    loadPlugins: vi.fn(async () => {}),
    togglePluginEnabled: vi.fn(async () => {}),
    updatePlugin: vi.fn(async () => true),
}))
vi.mock('../../../ts/plugins/apiV3/developMode', () => ({ hotReloadPluginFiles: vi.fn() }))
vi.mock('../../../ts/persona', () => ({
    exportPersona: vi.fn(async () => {}),
    selectUserImg: vi.fn(async () => {}),
    readPersonaFiles: vi.fn(async () => []),
    addPersonasFromPng: vi.fn(async () => []),
}))
vi.mock('../../../ts/media/charImageLookups', () => ({
    useCharImageLookups: () => ({ get: vi.fn(async () => 'background-image: none'), getIf: () => null, dispose: () => {} }),
}))
vi.mock('../../Setting/Pages/BotSettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/OtherBotSettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/PromptSettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/Module/ModuleSettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/HotkeySettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/UsageStatisticsPage.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/RemindersSettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/SlashCommandsSettings.svelte', () => ({ default: legacyStub }))
vi.mock('../../Setting/Pages/UserSettings.svelte', () => ({ default: () => {} }))
vi.mock('../../Setting/Pages/PluginSettings.svelte', () => ({ default: () => {} }))
vi.mock('../../Setting/Pages/PersonaSettings.svelte', () => ({ default: () => {} }))
vi.mock('../../Others/PluginDefinedIcon.svelte', () => ({ default: () => {} }))

import { setDatabase, type Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { cr, parseConcrete } from 'src/ts/themePack/colour'
import { CascadeModel, classCandidates, compileAppStyles, compileRules, readRepoFile } from 'src/styles/tests/cascadeModel'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { setSettingsSubLevel } from 'src/ts/settingsShell/settingsNavigation'
import CheckInput from '../../UI/GUI/CheckInput.svelte'
import KeyListInput from '../../UI/GUI/KeyListInput.svelte'
import SelectInput from '../../UI/GUI/SelectInput.svelte'
import SliderInput from '../../UI/GUI/SliderInput.svelte'
import TextInput from '../../UI/GUI/TextInput.svelte'
import SettingsLegalLinks from '../../Setting/SettingsLegalLinks.svelte'
import SettingsShellPage from '../SettingsShellPage.svelte'
import ShellSettingRow from '../ShellSettingRow.svelte'
import PluginsShellPage from '../PluginsShellPage.svelte'

const SCHEME = /(?<![\w-])(?:[\w[\]:&>*=.-]*:)?(bg|text|border|ring|outline)-(bgcolor|darkbg|textcolor2|textcolor|borderc|darkborderc|darkbutton|selected|draculared)(\/\d+)?(?![\w-])/
const SCHEME_BG = /(?<![\w-])bg-(bgcolor|darkbg|textcolor2?|borderc|darkborderc|darkbutton|selected|draculared)(?![\w-])/
const HOST = '[data-settings-scheme-host],[data-part="theme-pack-row"]'

const NATIVE = [0, 3, 4, 6, 10, 11, 12, 18, 19] as const
const LEGACY = [1, 2, 13, 14, 15, 17, 20, 21] as const

const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

function seedDb(): void {
    setDatabase({
        pluginCustomStorage: {},
        connections: [
            { id: 'c-custom', name: 'Local', provider: 'custom', key: 'sk-test-AAAA1234', url: 'https://l.invalid/v1' },
        ],
        proxyConnectionId: '',
        botPresets: [],
        customModels: [
            { id: 'xcustom:::1', internalId: 'm1', name: 'First', format: 0, tokenizer: 0, params: '', flags: [], connectionId: 'c-custom' },
        ],
        personas: [{ id: 'p0', name: 'Persona 0', icon: '', personaPrompt: '', note: '' }],
        selectedPersona: 0,
        username: 'Persona 0',
        userIcon: '',
        personaPrompt: '',
        userNote: '',
        characters: [],
        plugins: [{
            name: 'args', displayName: 'Shown args', script: '', version: '3.0', enabled: true, customLink: [],
            arguments: { text: 'string', count: 'int', mode: ['low', 'high'] },
            realArg: { text: 'start', count: 5, mode: 'low' },
            argMeta: {},
        }],
        currentPluginProvider: '',
    } as unknown as Database)
}

function shell(): HTMLElement {
    const root = document.createElement('div')
    root.setAttribute('data-part', 'settings-shell')
    document.body.appendChild(root)
    return root
}

function mountIn<P extends object>(component: Component<P>, props: P): HTMLElement {
    const root = shell()
    mounted.push(mount(component as unknown as Component<Record<string, unknown>>, { target: root, props: props as Record<string, unknown> }))
    flushSync()
    return root
}

function mountPage(index: number): HTMLElement {
    return mountIn(SettingsShellPage as unknown as Component<Record<string, unknown>>, { index, phone: false, scrollMemory: new Map<number, number>() })
}

function schemeElements(root: HTMLElement): Element[] {
    return [...root.querySelectorAll('*')].filter((el) => SCHEME.test(el.getAttribute('class') ?? ''))
}

function bareOf(root: HTMLElement): string[] {
    return schemeElements(root)
        .filter((el) => el.closest(HOST) === null)
        .map((el) => `${el.tagName.toLowerCase()}.${el.getAttribute('class')}`)
}

function expectHosted(root: HTMLElement): void {
    expect(schemeElements(root).length).toBeGreaterThan(0)
    expect(bareOf(root)).toEqual([])
    for (const host of root.querySelectorAll(HOST)) {
        expect(host.getAttribute('class') ?? '').not.toMatch(SCHEME_BG)
    }
}

beforeEach(() => {
    plat.tauri = false
    seedDb()
    DBState.db = DBState.db
})

afterEach(async () => {
    for (const component of mounted.splice(0)) await unmount(component)
    document.body.replaceChildren()
    setSettingsSubLevel(null)
    resetBackHandlersForTests()
})

describe('Settings shell scheme-host census, shared controls (MC-5114)', () => {
    test('CheckInput, plain and gray', () => {
        expectHosted(mountIn(CheckInput, { check: false, name: 'A' }))
        expectHosted(mountIn(CheckInput, { check: true, name: 'B', grayText: true }))
    })
    test('SliderInput', () => {
        expectHosted(mountIn(SliderInput, { value: 3, min: 0, max: 10 }))
    })
    test('KeyListInput', () => {
        expectHosted(mountIn(KeyListInput, { value: 'k1', unavailable: true }))
    })
    test('TextInput, plain and disabled', () => {
        expectHosted(mountIn(TextInput, { value: 'x' }))
        expectHosted(mountIn(TextInput, { value: 'x', disabled: true }))
    })
    test('SelectInput', () => {
        expectHosted(mountIn(SelectInput, { value: 'a' }))
    })
    test('SettingsLegalLinks', () => {
        expectHosted(mountIn(SettingsLegalLinks, {}))
    })
})

describe('Settings shell scheme-host census, mounted pages (T35)', () => {
    test.each(NATIVE)('native page %i: every scheme-drawn element has a host', async (index) => {
        const root = mountPage(index)
        await settle()
        expect(root.querySelector('[data-part="settings-view"]')).not.toBeNull()
        expect(root.querySelector('[data-test-legacy]')).toBeNull()
        // A page that draws no scheme utility has nothing to host; the states below that must draw one assert it.
        expect(bareOf(root)).toEqual([])
        for (const host of root.querySelectorAll(HOST)) expect(host.getAttribute('class') ?? '').not.toMatch(SCHEME_BG)
    })

    // Page 18 (connections list) draws no scheme utility; its detail view is asserted in the connection detail row below.
    test.each([0, 3, 6, 10, 11, 12])('native page %i reaches at least one scheme-drawn element', async (index) => {
        const root = mountPage(index)
        await settle()
        expect(schemeElements(root).length).toBeGreaterThan(0)
    })

    test('a ShellSettingRow without a registry item is not a host', async () => {
        const root = shell()
        const children = createRawSnippet(() => ({ render: () => '<span class="text-textcolor">own</span>' }))
        mounted.push(mount(ShellSettingRow as unknown as Component<Record<string, unknown>>, { target: root, props: { id: 'census.children', ctx: {}, children } }))
        flushSync()
        const row = root.querySelector('[data-setting-row="census.children"]')
        expect(row).not.toBeNull()
        expect(row!.matches('[data-settings-scheme-host]')).toBe(false)
        expect(schemeElements(root).length).toBeGreaterThan(0)
    })

    test.each(LEGACY)('legacy view %i: the stub is hosted through settings-view', async (index) => {
        const root = mountPage(index)
        await settle()
        const stub = root.querySelector('[data-test-legacy]')
        expect(stub).not.toBeNull()
        expect(schemeElements(root).length).toBeGreaterThan(0)
        expect(bareOf(root)).toEqual([])
        expect(root.querySelector('[data-part="settings-view"]')!.matches('[data-settings-scheme-host]')).toBe(true)
    })

    test.each(NATIVE)('T35n: native page %i settings-view carries no host', async (index) => {
        const root = mountPage(index)
        await settle()
        const view = root.querySelector('[data-part="settings-view"]')!
        expect(view.matches('[data-settings-scheme-host]')).toBe(false)
        const model = await paintModel(root, LIGHT_SCHEME, '')
        expect(model.custom(view, '--settings-text')).toBe(DARK_SCHEME.textcolor)
    })

    test('connection detail with models and the flags accordion open', async () => {
        const root = mountPage(18)
        await settle()
        root.querySelector<HTMLButtonElement>('[data-connection-open="c-custom"]')!.click()
        await settle()
        const card = root.querySelector('[data-part="settings-connection-model"]')
        expect(card).not.toBeNull()
        const flags = [...card!.querySelectorAll('button')].find((b) => b.textContent?.trim() === language.flags)
        expect(flags).toBeDefined()
        flags!.click()
        await settle()
        expect(schemeElements(card as HTMLElement).length).toBeGreaterThan(0)
        expect(bareOf(root)).toEqual([])
    })

    test('plugin arguments panel', async () => {
        const root = mountIn(PluginsShellPage as unknown as Component<Record<string, unknown>>, {})
        await settle()
        const toggle = root.querySelector<HTMLButtonElement>('[data-plugin="args"] [data-part="settings-plugin-settings-toggle"]')
        expect(toggle).not.toBeNull()
        toggle!.click()
        await settle()
        expect(schemeElements(root).length).toBeGreaterThan(0)
        expect(bareOf(root)).toEqual([])
    })

    test('persona editor', async () => {
        const root = mountPage(12)
        await settle()
        expect(root.querySelector('[data-part="settings-persona-editor"]')).not.toBeNull()
        expect(schemeElements(root).length).toBeGreaterThan(0)
        expect(bareOf(root)).toEqual([])
    })

    test('private network controls on Tauri: the help span is inside a host', async () => {
        plat.tauri = true
        const root = mountPage(6)
        await settle()
        const help = [...root.querySelectorAll('span')].find((s) => s.textContent === language.allowPrivateNetworkNativeHelp)
        expect(help).toBeDefined()
        expect(help!.closest(HOST)).not.toBeNull()
    })
})

// Paint rows (T17, T17b, T25, T25b, T25c, T36, T12b, T12c): the real Settings stylesheets in the shell's import order, over the
// mounted pages (and, where a page does not draw the case, a minimal element of the same classes). The shell root carries the
// classes SettingsShell gives it, because the host rule only matters against the canvas a pack paints there.
const DARK_SCHEME: Record<string, string> = { textcolor: '#f8f8f2', textcolor2: '#b8bfd0', bgcolor: '#282a36', darkbg: '#21222c', darkbutton: '#374151', selected: '#44475a', borderc: '#6272a4', darkborderc: '#4b5563', draculared: '#ff5555' }
const LIGHT_SCHEME: Record<string, string> = { textcolor: '#1c2140', textcolor2: '#4f5577', bgcolor: '#f6f7fb', darkbg: '#ffffff', darkbutton: '#eceef6', selected: '#e3e5ee', borderc: '#3d4ba8', darkborderc: '#858896', draculared: '#b3263c' }
const SHELL_ROOT_CLASS = 'h-full w-full flex flex-col bg-(--settings-canvas) text-(--settings-text) rs-setting-cont'

function shellStyles(): string[] {
    const source = readRepoFile('src/lib/SettingsShell/SettingsShell.svelte')
    return [...source.matchAll(/^\s*import\s+'([^']+\.css)'\s*$/gm)].map((m) => path.posix.normalize(path.posix.join('src/lib/SettingsShell', m[1])))
}

async function paintModel(root: HTMLElement, scheme: Record<string, string>, packCss: string, area = 'settings', base = 'dark'): Promise<CascadeModel> {
    root.className = SHELL_ROOT_CLASS
    const html = document.documentElement
    html.removeAttribute('style')
    for (const [name, value] of Object.entries(scheme)) html.style.setProperty(`--risu-theme-${name}`, value)
    html.setAttribute('data-theme-pack-base', base)
    html.setAttribute('data-theme-pack-area', area)
    const tailwind = await compileAppStyles(classCandidates(document.body.innerHTML))
    return new CascadeModel(compileRules([tailwind, ...shellStyles().map((file) => ({ name: file, css: readRepoFile(file) })), { name: 'pack', css: packCss }]))
}

function backdrop(model: CascadeModel, el: Element): string | null {
    for (let node: Element | null = el; node !== null; node = node.parentElement) {
        const bg = model.painted(node)['background-color']
        if (bg !== undefined && !/^#[0-9a-f]{6}00$/i.test(bg)) return bg.slice(0, 7)
    }
    return null
}

function ratioOf(model: CascadeModel, el: Element): number {
    const text = parseConcrete(model.painted(el).color.slice(0, 7))
    const bg = backdrop(model, el)
    const back = bg === null ? null : parseConcrete(bg)
    if (text === null || back === null) throw new Error(`no colour pair for ${el.tagName}.${el.getAttribute('class')}`)
    return cr(text, back)
}

/** Elements drawn with a scheme text utility whose colour falls below 4.5:1 on the background behind them. */
function unreadable(root: HTMLElement, model: CascadeModel): { checked: number, low: string[] } {
    const drawn = [...root.querySelectorAll('*')].filter((el) => /(?:^|\s)text-textcolor2?(?:\s|$)/.test(el.getAttribute('class') ?? ''))
    return { checked: drawn.length, low: drawn.filter((el) => ratioOf(model, el) < 4.5).map((el) => `${el.tagName.toLowerCase()}.${el.getAttribute('class')}`) }
}

describe('Settings shell scheme-host paint (MC-5114)', () => {
    afterEach(() => {
        document.documentElement.removeAttribute('style')
        document.documentElement.removeAttribute('data-theme-pack-base')
        document.documentElement.removeAttribute('data-theme-pack-area')
    })

    test('T17b: a pack canvas of the opposite lightness leaves the Display page low-power label readable (dark scheme, light canvas)', async () => {
        const root = mountPage(3)
        await settle()
        const label = root.querySelector('[data-part="settings-low-power"] label')
        expect(label).not.toBeNull()
        const model = await paintModel(root, DARK_SCHEME, ':root{--settings-canvas:#ffffff;--settings-text:#1c2140}')
        expect(ratioOf(model, label as Element)).toBeGreaterThanOrEqual(4.5)
        const { checked, low } = unreadable(root, model)
        expect(checked).toBeGreaterThan(0)
        expect(low).toEqual([])
    })

    test('T25: a legacy view and a registry control row stay readable on a dark pack canvas under a light scheme', async () => {
        const legacy = mountPage(1)
        await settle()
        const stub = legacy.querySelector('[data-test-legacy]')
        expect(stub).not.toBeNull()
        const model = await paintModel(legacy, LIGHT_SCHEME, ':root{--settings-canvas:#21222c}')
        expect(ratioOf(model, stub as Element)).toBeGreaterThanOrEqual(4.5)
        const row = mountPage(11)
        await settle()
        const rowModel = await paintModel(row, LIGHT_SCHEME, ':root{--settings-canvas:#21222c}')
        const { checked, low } = unreadable(row, rowModel)
        expect(checked).toBeGreaterThan(0)
        expect(low).toEqual([])
    })

    test('T25b: inside a host a pack value for --settings-text does not reach the scheme-drawn text', async () => {
        const root = mountPage(1)
        await settle()
        const stub = root.querySelector('[data-test-legacy]') as Element
        const model = await paintModel(root, LIGHT_SCHEME, ':root{--settings-text:#f8f8f2}')
        expect(model.custom(stub, '--settings-text')).toBe(LIGHT_SCHEME.textcolor)
    })

    test('T25c: the hosted select in the connection detail model card reaches 4.5:1 on a dark pack canvas under a light scheme', async () => {
        const root = mountPage(18)
        await settle()
        root.querySelector<HTMLButtonElement>('[data-connection-open="c-custom"]')!.click()
        await settle()
        const select = root.querySelector('[data-part="settings-connection-model"] [data-settings-scheme-host] select.risu-select')
        expect(select).not.toBeNull()
        expect((select as Element).getAttribute('class')).toMatch(/(?:^|\s)bg-transparent(?:\s|$)/)
        const model = await paintModel(root, LIGHT_SCHEME, ':root{--settings-canvas:#21222c}')
        expect(model.painted(select as Element)['background-color']).toBe(`${LIGHT_SCHEME.bgcolor}ff`)
        expect(ratioOf(model, select as Element)).toBeGreaterThanOrEqual(4.5)
    })

    test('T36: a host element keeps a text utility of its own (text-draculared, grayed text)', async () => {
        document.body.innerHTML = '<div data-part="settings-shell"><label id="d" data-settings-scheme-host class="text-draculared">x</label><label id="g" data-settings-scheme-host class="text-textcolor2">y</label><label id="n" data-settings-scheme-host>z</label></div>'
        const root = document.querySelector('[data-part="settings-shell"]') as HTMLElement
        const model = await paintModel(root, DARK_SCHEME, '')
        expect(model.painted(document.getElementById('d')!).color).toBe(`${DARK_SCHEME.draculared}ff`)
        expect(model.painted(document.getElementById('g')!).color).toBe(`${DARK_SCHEME.textcolor2}ff`)
        expect(model.painted(document.getElementById('n')!).color).toBe(`${DARK_SCHEME.textcolor}ff`)
    })

    test('T12b: with another area the host rule paints nothing', async () => {
        document.body.innerHTML = '<div data-part="settings-shell"><label id="h" data-settings-scheme-host>x</label></div>'
        const root = document.querySelector('[data-part="settings-shell"]') as HTMLElement
        const model = await paintModel(root, DARK_SCHEME, '', 'home')
        expect(model.painted(document.getElementById('h')!)['background-color']).toBeUndefined()
        const on = await paintModel(root, DARK_SCHEME, '', 'settings')
        expect(on.painted(document.getElementById('h')!)['background-color']).toBe(`${DARK_SCHEME.bgcolor}ff`)
    })

    // The cascade model paints colours only, so the restored color-scheme is guarded on the rule text.
    test('T12d: the host rule restores the scheme color-scheme', () => {
        const css = readRepoFile('src/styles/settings-pack-base.css')
        const rule = css.match(/\[data-settings-scheme-host\][^{]*\{([^}]*)\}/)
        expect(rule).not.toBeNull()
        expect(rule![1]).toMatch(/color-scheme:\s*var\(--risu-theme-role-color-scheme,\s*dark\)/)
    })

    test('T12c: a host outside the shell (a popup over Settings) keeps the overlay roles', async () => {
        document.body.innerHTML = '<div data-part="settings-shell"></div><div class="overlay-host"><label id="o" data-settings-scheme-host>x</label></div>'
        const root = document.querySelector('[data-part="settings-shell"]') as HTMLElement
        const model = await paintModel(root, DARK_SCHEME, '')
        expect(model.painted(document.getElementById('o')!)['background-color']).toBeUndefined()
    })
})
