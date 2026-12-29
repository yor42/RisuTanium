// @vitest-environment happy-dom

/**
 * The Plugins page of the Settings shell, mounted for real over a real `$state` database: a retired plugin
 * (API 2.1, 2 or 1) is data only and stays byte-equal through every action the page offers; a 3.0 plugin shows
 * its version and access lines and a labelled switch; the update check runs once when the page opens and at
 * most once a day; removal confirms, then offers an undo that restores the identical entry; typed arguments
 * save on blur, Enter or teardown and an invalid number is refused; the settings-file import and the starter
 * download work from the page.
 *
 * MOCKED: the plugin runtime (`plugins.svelte`), the alert functions, `stores.svelte`, the toast host (the posted
 * undo actions are run by the test), `downloadFile`, the file picker and `fetch`. A pass says nothing about the
 * native save picker or the real update transport.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuPlugin } from '../../ts/plugins/plugins.svelte'
import type { UndoToastInit } from '../../ts/toast/toastHost.svelte'

//#region module mocks

const mocks = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    select: vi.fn(async (_items: string[]) => '2'),
    error: vi.fn(),
    notify: vi.fn(),
    pick: vi.fn(async (): Promise<{ name: string, data: Uint8Array } | null> => null),
    download: vi.fn(async (_name: string, _data: unknown) => true),
    toggle: vi.fn(async (_plugin: unknown) => { }),
    load: vi.fn(async () => { }),
    update: vi.fn(async (_plugin: unknown) => true),
    undoToast: vi.fn(),
    toast: vi.fn(),
    input: vi.fn(async (_message: string, _datalist?: unknown, _value?: string, _options?: { cancel?: string }): Promise<string> => ''),
    offerState: vi.fn((_running: boolean): 'hidden' | { count: number } => 'hidden'),
    importAliases: vi.fn(async (): Promise<{ status: string }> => ({ status: 'imported' })),
    dismiss: vi.fn(),
    running: vi.fn(() => false),
}))

vi.mock(import('../../ts/alert'), () => ({
    alertConfirm: mocks.confirm,
    alertSelect: mocks.select,
    alertError: mocks.error,
    alertNormal: mocks.notify,
    alertInput: mocks.input,
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../ts/alert'))

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        hotReloading: [] as string[],
    } as unknown as typeof import('../../ts/stores.svelte')
})

vi.mock(import('../../ts/plugins/plugins.svelte'), () => ({
    importPlugin: vi.fn(),
    loadPlugins: mocks.load,
    togglePluginEnabled: mocks.toggle,
    updatePlugin: mocks.update,
}) as unknown as typeof import('../../ts/plugins/plugins.svelte'))

vi.mock(import('../../ts/plugins/apiV3/developMode'), () => ({
    hotReloadPluginFiles: vi.fn(),
}) as unknown as typeof import('../../ts/plugins/apiV3/developMode'))

vi.mock(import('../../ts/toast/toastHost.svelte'), () => ({
    postUndoToast: mocks.undoToast,
    postToast: mocks.toast,
}) as unknown as typeof import('../../ts/toast/toastHost.svelte'))

// The offer core is the real one's seam: its own suites cover the state and the import. Here only the page's use of it is checked.
vi.mock(import('../../ts/pluginImport/offer'), () => ({
    pluginManagerOfferState: mocks.offerState,
    importPluginManagerAliases: mocks.importAliases,
    dismiss: mocks.dismiss,
}) as unknown as typeof import('../../ts/pluginImport/offer'))

vi.mock(import('../../ts/pluginImport/run'), () => ({
    pluginImportRunning: mocks.running,
}) as unknown as typeof import('../../ts/pluginImport/run'))

vi.mock(import('../../ts/globalApi.svelte'), () => ({
    downloadFile: mocks.download,
}) as unknown as typeof import('../../ts/globalApi.svelte'))

vi.mock(import('../../ts/util'), () => ({
    selectSingleFile: mocks.pick,
}) as unknown as typeof import('../../ts/util'))

//#endregion

import { language } from '../../lang'
import { ALERT_INPUT_CANCEL } from '../../ts/alertCancel'
import { fillLang } from '../../lang/fill'
import { PLUGIN_UPDATE_CHECK_KEY } from '../../ts/plugins/pluginUpdateCheck'
import { DBState, hotReloading } from '../../ts/stores.svelte'
import PluginsShellPage from './PluginsShellPage.svelte'

//#region helpers

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function settle(): Promise<void> {
    await sleep(20)
    flushSync()
}

function plugin(name: string, over: Partial<RisuPlugin> = {}): RisuPlugin {
    return {
        name, displayName: 'Shown ' + name, script: '', version: '3.0', arguments: {}, realArg: {},
        customLink: [], argMeta: {}, enabled: true, ...over,
    }
}

function installDb(plugins: RisuPlugin[], provider = ''): void {
    DBState.db = { plugins, currentPluginProvider: provider } as unknown as Database
}

/** The start of a plugin file as the update probe reads it: header lines first. */
const head = (version: string) => `//@name X\n//@api 3.0\n//@version ${version}\n\ncode()`

function stubFetch(answers: Record<string, { status: number, version?: string }>) {
    const fetchMock = vi.fn(async (url: string) => {
        const answer = answers[url] ?? { status: 404 }
        return {
            ok: answer.status >= 200 && answer.status < 300,
            status: answer.status,
            text: async () => head(answer.version ?? '1.0.0'),
            arrayBuffer: async () => new Uint8Array([7, 8, 9]).buffer,
        }
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
}

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

function render(): Mounted {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const entry = { target, app: mount(PluginsShellPage, { target, props: {} }) as unknown as Record<string, unknown> }
    mounted.push(entry)
    flushSync()
    return entry
}

async function unmountOne(entry: Mounted): Promise<void> {
    await unmount(entry.app as never)
    entry.target.remove()
    mounted = mounted.filter((m) => m !== entry)
}

const item = (target: HTMLElement, name: string) => target.querySelector<HTMLElement>(`[data-plugin="${name}"]`)!
const part = <T extends HTMLElement = HTMLElement>(root: HTMLElement, name: string) => root.querySelector<T>(`[data-part="${name}"]`)
const strip = (target: HTMLElement) => part(target, 'settings-plugins-results')!.textContent ?? ''

beforeEach(() => {
    // happy-dom offers `checkVisibility` but has no layout. Without it the windowed list mounts its rows with the page.
    Object.defineProperty(HTMLElement.prototype, 'checkVisibility', { configurable: true, value: undefined })
    localStorage.clear()
    for (const mock of Object.values(mocks)) mock.mockClear()
    mocks.confirm.mockImplementation(async () => true)
    mocks.select.mockImplementation(async () => '2')
    mocks.pick.mockImplementation(async () => null)
    mocks.update.mockImplementation(async () => true)
    mocks.input.mockImplementation(async () => '')
    mocks.offerState.mockImplementation(() => 'hidden')
    mocks.importAliases.mockImplementation(async () => ({ status: 'imported' }))
    mocks.running.mockImplementation(() => false)
    stubFetch({})
})

afterEach(async () => {
    for (const entry of [...mounted]) await unmountOne(entry)
    vi.unstubAllGlobals()
})

//#endregion

describe('a retired plugin row', () => {
    test.each([['2.1', 'API V2.1'], [2, 'API V2'], [1, 'API V1']] as const)('guard: API %s lists with the retired line and a disabled switch, and its saved data stays byte-equal through every action', async (version, api) => {
        installDb([
            plugin('old', { version, enabled: true, updateURL: 'https://example.invalid/old.js', versionOfPlugin: '1.0.0', arguments: { k: 'string' }, realArg: { k: 'v' } }),
            plugin('live'),
        ])
        const before = JSON.stringify(DBState.db.plugins)
        stubFetch({ 'https://example.invalid/old.js': { status: 200, version: '2.0.0' } })

        const { target } = render()
        await settle()
        const row = item(target, 'old')
        const sw = part<HTMLButtonElement>(row, 'settings-plugin-enable')!

        expect(row.textContent).toContain('Shown old')
        expect(part(row, 'settings-plugin-access-level')!.textContent).toContain(api)
        expect(sw.disabled).toBe(true)
        expect(sw.getAttribute('role')).toBe('switch')
        expect(sw.getAttribute('aria-checked')).toBe('false')
        expect(sw.getAttribute('aria-describedby')).toBe(part(row, 'settings-plugin-access-level')!.id)
        expect(part(row, 'settings-plugin-settings-file')).toBeNull()
        expect(part(row, 'settings-plugin-settings-toggle')).toBeNull()
        expect(JSON.stringify(DBState.db.plugins)).toBe(before)

        part<HTMLButtonElement>(target, 'settings-plugins-check')!.click()
        await settle()
        sw.click()
        await settle()

        // happy-dom may drop a click on a disabled button; the handler itself also refuses a non-runnable plugin.
        expect(mocks.toggle).not.toHaveBeenCalled()
        expect(JSON.stringify(DBState.db.plugins)).toBe(before)
    })
})

describe('a 3.0 plugin row', () => {
    test('behaviour: it shows the version and access lines and its switch toggles through togglePluginEnabled', async () => {
        installDb([plugin('p', { versionOfPlugin: '1.2.0', allowedIPC: ['a', 'b'], enabled: false })])
        const { target } = render()
        const row = item(target, 'p')
        const sw = part<HTMLButtonElement>(row, 'settings-plugin-enable')!

        expect(part(row, 'settings-plugin-version')!.textContent).toBe('v1.2.0 · API 3.0')
        expect(part(row, 'settings-plugin-access-level')!.textContent).toContain(language.pluginsPage.accessLimited)
        expect(part(row, 'settings-plugin-ipc')!.textContent).toBe(fillLang(language.pluginsPage.accessIpc, { count: 2 }))
        expect(sw.getAttribute('role')).toBe('switch')
        expect(sw.getAttribute('aria-checked')).toBe('false')
        expect(sw.getAttribute('aria-label')).toBe('Shown p')
        expect(sw.disabled).toBe(false)
        expect(target.querySelectorAll('[role="button"] button').length).toBe(0)

        sw.click()
        await settle()

        expect(mocks.toggle).toHaveBeenCalledTimes(1)
        expect(mocks.toggle.mock.calls[0][0]).toBe(DBState.db.plugins[0])
    })

    test('invariant: the hot-reload badge takes the shell scheme colours, not Tailwind palette colours', () => {
        installDb([plugin('p')])
        hotReloading.push('p')
        try {
            const { target } = render()
            const badge = [...item(target, 'p').querySelectorAll<HTMLElement>('span')].find((el) => el.textContent === language.settingsPage.hotBadge)!
            expect(badge.textContent).toBe(language.settingsPage.hotBadge)
            expect(badge.className).toContain('bg-(--settings-selected)')
            expect(badge.className).toContain('text-(--settings-on-selected)')
            expect(badge.className).not.toMatch(/amber|text-white/)
        } finally {
            hotReloading.length = 0
        }
    })

    test('behaviour: the switch reflects the saved enabled state', async () => {
        installDb([plugin('p', { enabled: true }), plugin('q', { enabled: false })])
        const { target } = render()
        expect(part(item(target, 'p'), 'settings-plugin-enable')!.getAttribute('aria-checked')).toBe('true')
        expect(part(item(target, 'q'), 'settings-plugin-enable')!.getAttribute('aria-checked')).toBe('false')
    })
})

describe('the update check', () => {
    const urls = { 'https://example.invalid/good.js': { status: 200, version: '1.0.0' }, 'https://example.invalid/bad.js': { status: 500 } }

    function checkable(): RisuPlugin[] {
        return [
            plugin('good', { updateURL: 'https://example.invalid/good.js', versionOfPlugin: '1.0.0' }),
            plugin('bad', { updateURL: 'https://example.invalid/bad.js', versionOfPlugin: '1.0.0', displayName: 'Bad One' }),
        ]
    }

    test('behaviour: the first open checks once per address, a re-render does not, and a failure is named', async () => {
        installDb(checkable())
        const fetchMock = stubFetch(urls)
        const { target } = render()
        await settle()

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(strip(target)).toContain(fillLang(language.pluginsPage.resultFailed, { count: 1, names: 'Bad One' }))

        DBState.db.plugins[0].realArg = { touched: 1 }
        flushSync()
        await settle()
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    test('behaviour: a reopen within a day shows the stored result without fetching; Check now fetches again and updates the record', async () => {
        installDb(checkable())
        const first = stubFetch(urls)
        const open = render()
        await settle()
        expect(first).toHaveBeenCalledTimes(2)
        await unmountOne(open)

        const second = stubFetch({ ...urls, 'https://example.invalid/bad.js': { status: 200, version: '1.0.0' } })
        const reopened = render()
        await settle()
        expect(second).not.toHaveBeenCalled()
        expect(strip(reopened.target)).toContain('Bad One')

        part<HTMLButtonElement>(reopened.target, 'settings-plugins-check')!.click()
        await settle()

        expect(second).toHaveBeenCalledTimes(2)
        expect(strip(reopened.target)).toContain(language.pluginsPage.resultAllCurrent)
        expect(strip(reopened.target)).not.toContain('Bad One')
        expect(JSON.parse(localStorage.getItem(PLUGIN_UPDATE_CHECK_KEY)!).outcomes.every((o: { kind: string }) => o.kind === 'current')).toBe(true)
    })

    test('behaviour: a stale record (over a day old) is checked again on open', async () => {
        installDb(checkable())
        localStorage.setItem(PLUGIN_UPDATE_CHECK_KEY, JSON.stringify({ checkedAt: Date.now() - 25 * 60 * 60 * 1000, outcomes: [] }))
        const fetchMock = stubFetch(urls)
        render()
        await settle()
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    test('behaviour: with no update address there is no check button and no fetch', async () => {
        installDb([plugin('plain')])
        const fetchMock = stubFetch({})
        const { target } = render()
        await settle()
        expect(part(target, 'settings-plugins-check')).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    test('behaviour: a newer version shows a chip and Update confirms then updates; a failed update shows an error toast', async () => {
        installDb([plugin('up', { updateURL: 'https://example.invalid/up.js', versionOfPlugin: '1.0.0' })])
        stubFetch({ 'https://example.invalid/up.js': { status: 200, version: '2.0.0' } })
        const { target } = render()
        await settle()
        const row = item(target, 'up')

        expect(part(row, 'settings-plugin-update-chip')!.textContent).toBe(fillLang(language.pluginsPage.updateChip, { version: '2.0.0' }))

        part<HTMLButtonElement>(row, 'settings-plugin-update')!.click()
        await settle()
        expect(mocks.confirm).toHaveBeenCalledWith(language.pluginUpdateFoundInstallIt)
        expect(mocks.update).toHaveBeenCalledTimes(1)
        expect(mocks.toast).not.toHaveBeenCalled()

        mocks.update.mockImplementation(async () => false)
        part<HTMLButtonElement>(row, 'settings-plugin-update')!.click()
        await settle()
        expect(mocks.toast).toHaveBeenCalledTimes(1)
        expect((mocks.toast.mock.calls[0][0] as { kind: string }).kind).toBe('error')
    })
})

describe('removing a plugin', () => {
    test('behaviour: yes removes the plugin and offers an undo that restores the identical entry and the provider', async () => {
        installDb([plugin('a'), plugin('b', { realArg: { k: 'saved' } }), plugin('c')], 'b')
        const target = DBState.db.plugins[1]
        const before = JSON.stringify(target)
        const { target: root } = render()

        part<HTMLButtonElement>(item(root, 'b'), 'settings-plugin-remove')!.click()
        await settle()

        expect(mocks.confirm).toHaveBeenCalledWith(fillLang(language.pluginsPage.removeConfirm, { name: 'Shown b' }))
        expect(DBState.db.plugins.map((p) => p.name)).toEqual(['a', 'c'])
        expect(DBState.db.currentPluginProvider).toBe('')
        expect(mocks.load).toHaveBeenCalledTimes(1)
        expect(mocks.undoToast).toHaveBeenCalledTimes(1)

        const posted = mocks.undoToast.mock.calls[0][0] as UndoToastInit
        expect(posted.text).toBe(fillLang(language.pluginsPage.removed, { name: 'Shown b' }))
        const outcome = await posted.action.run()

        expect(outcome.ok).toBe(true)
        expect(DBState.db.plugins[1]).toBe(target)
        expect(JSON.stringify(DBState.db.plugins[1])).toBe(before)
        expect(DBState.db.currentPluginProvider).toBe('b')
    })

    test('behaviour: no leaves everything as it was', async () => {
        installDb([plugin('a')])
        mocks.confirm.mockImplementation(async () => false)
        const { target } = render()

        part<HTMLButtonElement>(item(target, 'a'), 'settings-plugin-remove')!.click()
        await settle()

        expect(DBState.db.plugins).toHaveLength(1)
        expect(mocks.undoToast).not.toHaveBeenCalled()
        expect(mocks.load).not.toHaveBeenCalled()
    })
})

describe('the arguments panel', () => {
    function withArgs(): RisuPlugin {
        return plugin('args', {
            arguments: { text: 'string', note: 'string', count: 'int', mode: ['low', 'high'] },
            realArg: { text: 'start', note: 'n0', count: 5, mode: 'low' },
            argMeta: { note: { textarea: '1' } },
        })
    }

    async function open(): Promise<{ root: HTMLElement, entry: Mounted }> {
        installDb([withArgs()])
        const entry = render()
        part<HTMLButtonElement>(item(entry.target, 'args'), 'settings-plugin-settings-toggle')!.click()
        await settle()
        return { root: item(entry.target, 'args'), entry }
    }

    /** The field a visible label points at, the way a screen reader resolves it. */
    function field(root: HTMLElement, label: string): HTMLInputElement {
        const named = Array.from(root.querySelectorAll('label')).find((l) => l.textContent === label)
        if (!named) throw new Error('no label ' + label)
        return root.querySelector<HTMLInputElement>('#' + CSS.escape(named.htmlFor))!
    }

    function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        el.value = value
        el.dispatchEvent(new Event('input', { bubbles: true }))
    }

    test('behaviour: select options show their own text and the disclosure is expanded', async () => {
        const { root } = await open()
        expect(Array.from(root.querySelectorAll('option')).map((o) => o.textContent?.trim())).toEqual(['low', 'high'])
        expect(part(root, 'settings-plugin-settings-toggle')!.getAttribute('aria-expanded')).toBe('true')
    })

    test('behaviour: typing alone writes nothing; blur and Enter write; a textarea ignores Enter', async () => {
        const { root } = await open()
        const text = field(root, 'text')
        const note = field(root, 'note') as unknown as HTMLTextAreaElement

        type(text, 'typed')
        expect(DBState.db.plugins[0].realArg.text).toBe('start')
        text.dispatchEvent(new Event('blur'))
        expect(DBState.db.plugins[0].realArg.text).toBe('typed')

        type(text, 'entered')
        text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        expect(DBState.db.plugins[0].realArg.text).toBe('entered')

        type(note, 'line1')
        note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        expect(DBState.db.plugins[0].realArg.note).toBe('n0')
        note.dispatchEvent(new Event('blur'))
        expect(DBState.db.plugins[0].realArg.note).toBe('line1')
    })

    test('behaviour: an uncommitted draft is written when the page is torn down', async () => {
        const { root, entry } = await open()
        type(field(root, 'text'), 'late')
        expect(DBState.db.plugins[0].realArg.text).toBe('start')

        await unmountOne(entry)

        expect(DBState.db.plugins[0].realArg.text).toBe('late')
    })

    test('behaviour: a number saves as a number; an invalid one is refused, shown again as stored and explained', async () => {
        const { root } = await open()
        const count = field(root, 'count')

        type(count, '12')
        count.dispatchEvent(new Event('blur'))
        expect(DBState.db.plugins[0].realArg.count).toBe(12)

        type(count, 'abc')
        count.dispatchEvent(new Event('blur'))
        await settle()
        expect(DBState.db.plugins[0].realArg.count).toBe(12)
        expect(count.value).toBe('12')
        expect(part(root, 'settings-plugin-arg-invalid')!.textContent).toBe(language.pluginsPage.numberInvalid)

        type(count, '13')
        await settle()
        expect(part(root, 'settings-plugin-arg-invalid')!.textContent).toBe('')
    })

    test('behaviour: focusing and leaving a field without typing writes nothing and shows no error', async () => {
        installDb([plugin('args', {
            arguments: { five: 'int', empty: 'int', word: 'string' },
            realArg: { five: '5', empty: '', word: 'w' },
        })])
        const entry = render()
        part<HTMLButtonElement>(item(entry.target, 'args'), 'settings-plugin-settings-toggle')!.click()
        await settle()
        const root = item(entry.target, 'args')

        for (const label of ['five', 'empty', 'word']) {
            const el = field(root, label)
            el.dispatchEvent(new Event('focus'))
            el.dispatchEvent(new Event('blur'))
        }
        await settle()

        expect(DBState.db.plugins[0].realArg).toEqual({ five: '5', empty: '', word: 'w' })
        expect(field(root, 'five').value).toBe('5')
        expect(field(root, 'empty').value).toBe('')
        expect(Array.from(root.querySelectorAll('[data-part="settings-plugin-arg-invalid"]')).map((n) => n.textContent)).toEqual(['', ''])
    })
})

describe('the settings-file import and the starter template', () => {
    test('behaviour: an import offers one undo with the replaced count, and Undo restores the previous values', async () => {
        installDb([plugin('s', { arguments: { key: 'string' }, realArg: { key: 'old' }, enabled: false })])
        const { target } = render()
        mocks.select.mockImplementation(async () => '1')
        mocks.pick.mockImplementation(async () => ({
            name: 'f.json',
            data: new TextEncoder().encode(JSON.stringify({ type: 'risutanium-plugin-settings', version: 1, plugin: { name: 's', values: { key: 'new' } } })),
        }))

        part<HTMLButtonElement>(item(target, 's'), 'settings-plugin-settings-file')!.click()
        await settle()

        expect(DBState.db.plugins[0].realArg.key).toBe('new')
        expect(mocks.undoToast).toHaveBeenCalledTimes(1)
        expect(mocks.notify).not.toHaveBeenCalled()
        const posted = mocks.undoToast.mock.calls[0][0] as UndoToastInit
        expect(posted.text).toContain('Updated 1 value(s) of "s"')

        const outcome = await posted.action.run()
        expect(outcome.ok).toBe(true)
        expect(DBState.db.plugins[0].realArg.key).toBe('old')
    })

    test('behaviour: an undo after a later edit is refused and keeps the later value', async () => {
        installDb([plugin('s', { arguments: { key: 'string' }, realArg: { key: 'old' }, enabled: false })])
        const { target } = render()
        mocks.select.mockImplementation(async () => '1')
        mocks.pick.mockImplementation(async () => ({
            name: 'f.json',
            data: new TextEncoder().encode(JSON.stringify({ type: 'risutanium-plugin-settings', version: 1, plugin: { name: 's', values: { key: 'new' } } })),
        }))
        part<HTMLButtonElement>(item(target, 's'), 'settings-plugin-settings-file')!.click()
        await settle()
        DBState.db.plugins[0].realArg.key = 'later'

        const outcome = await (mocks.undoToast.mock.calls[0][0] as UndoToastInit).action.run()

        expect(outcome.ok).toBe(false)
        expect(DBState.db.plugins[0].realArg.key).toBe('later')
    })

    test('behaviour: the starter template downloads through downloadFile', async () => {
        installDb([])
        const fetchMock = stubFetch({ '/plugin_start.7z': { status: 200 } })
        const { target } = render()
        mocks.select.mockImplementation(async () => '1')

        part<HTMLButtonElement>(target, 'settings-plugins-dev')!.click()
        await settle()

        expect(fetchMock).toHaveBeenCalledWith('/plugin_start.7z')
        expect(mocks.download).toHaveBeenCalledTimes(1)
        expect(mocks.download.mock.calls[0][0]).toBe('plugin_starter.7z')
        expect(mocks.error).not.toHaveBeenCalled()
    })

    test('behaviour: a failed starter fetch is reported and nothing is downloaded', async () => {
        installDb([])
        stubFetch({})
        const { target } = render()
        mocks.select.mockImplementation(async () => '1')

        part<HTMLButtonElement>(target, 'settings-plugins-dev')!.click()
        await settle()

        expect(mocks.download).not.toHaveBeenCalled()
        expect(mocks.error).toHaveBeenCalledWith(language.pluginsPage.starterFailed)
    })

    test('behaviour: the empty list says so', async () => {
        installDb([])
        const { target } = render()
        expect(target.textContent).toContain(language.noPlugins)
    })
})

describe('arranging the list', () => {
    const names = () => DBState.db.plugins.map((p) => p.name)
    const arrange = (target: HTMLElement) => part<HTMLButtonElement>(target, 'settings-plugins-arrange')!

    test('behaviour: a single plugin has nothing to arrange', () => {
        installDb([plugin('a')])
        const { target } = render()
        expect(part(target, 'settings-plugins-arrange')).toBeNull()
    })

    test('behaviour: Arrange shows the order note and only the move buttons, named after the plugin label, 44 px targets', async () => {
        installDb([plugin('a'), plugin('b'), plugin('c')])
        const { target } = render()
        expect(part(target, 'settings-plugins-order-note')).toBeNull()

        arrange(target).click()
        await settle()

        const note = part(target, 'settings-plugins-order-note')!
        expect(note.textContent).toBe(language.pluginsPage.orderNote)
        // MC-11895: the copy promises list order and start order, never hook order.
        expect(note.textContent).not.toMatch(/hook/i)
        const row = item(target, 'b')
        const up = part<HTMLButtonElement>(row, 'settings-plugin-move-up')!
        const down = part<HTMLButtonElement>(row, 'settings-plugin-move-down')!
        expect(up.getAttribute('aria-label')).toBe(fillLang(language.pluginsPage.moveUp, { name: 'Shown b' }))
        expect(down.getAttribute('aria-label')).toBe(fillLang(language.pluginsPage.moveDown, { name: 'Shown b' }))
        for (const button of [up, down]) {
            expect(button.className).toContain('min-h-11')
            expect(button.className).toContain('min-w-11')
        }
        for (const hidden of ['settings-plugin-remove', 'settings-plugin-export', 'settings-plugin-rename', 'settings-plugin-enable']) {
            expect(part(row, hidden), hidden).toBeNull()
        }
        expect(arrange(target).textContent).toContain(language.pluginsPage.arrangeDone)
    })

    test('behaviour: Move up is disabled on the first row and Move down on the last', async () => {
        installDb([plugin('a'), plugin('b'), plugin('c')])
        const { target } = render()
        arrange(target).click()
        await settle()

        expect(part<HTMLButtonElement>(item(target, 'a'), 'settings-plugin-move-up')!.disabled).toBe(true)
        expect(part<HTMLButtonElement>(item(target, 'a'), 'settings-plugin-move-down')!.disabled).toBe(false)
        expect(part<HTMLButtonElement>(item(target, 'b'), 'settings-plugin-move-up')!.disabled).toBe(false)
        expect(part<HTMLButtonElement>(item(target, 'b'), 'settings-plugin-move-down')!.disabled).toBe(false)
        expect(part<HTMLButtonElement>(item(target, 'c'), 'settings-plugin-move-down')!.disabled).toBe(true)
        expect(part<HTMLButtonElement>(item(target, 'c'), 'settings-plugin-move-up')!.disabled).toBe(false)
    })

    test('behaviour: Move down and Move up reorder the same entries, without a reload; Done restores the row actions', async () => {
        installDb([plugin('a'), plugin('b'), plugin('c')])
        const before = [...DBState.db.plugins]
        const { target } = render()
        arrange(target).click()
        await settle()

        part<HTMLButtonElement>(item(target, 'a'), 'settings-plugin-move-down')!.click()
        await settle()
        expect(names()).toEqual(['b', 'a', 'c'])
        expect(DBState.db.plugins[1]).toBe(before[0])
        expect(Array.from(target.querySelectorAll('[data-plugin]')).map((el) => el.getAttribute('data-plugin'))).toEqual(['b', 'a', 'c'])

        part<HTMLButtonElement>(item(target, 'c'), 'settings-plugin-move-up')!.click()
        await settle()
        expect(names()).toEqual(['b', 'c', 'a'])
        expect(DBState.db.plugins.every((entry) => before.includes(entry))).toBe(true)
        expect(mocks.load).not.toHaveBeenCalled()

        arrange(target).click()
        await settle()
        expect(part(target, 'settings-plugins-order-note')).toBeNull()
        expect(part(item(target, 'a'), 'settings-plugin-remove')).not.toBeNull()
        expect(part(item(target, 'a'), 'settings-plugin-move-up')).toBeNull()
    })

    describe('dragging a row by its grip', () => {
        const ROW_PITCH = 100
        const ROW_HEIGHT = 80
        let scrollers: HTMLElement[] = []

        function rect(top: number, height: number): DOMRect {
            return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) }
        }

        function pointer(type: string, clientY: number): PointerEvent {
            return new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientY, bubbles: true, cancelable: true })
        }

        // The page lives inside the settings page scroller, as in the shell; the drag captures the pointer there.
        function renderScrolled(): { target: HTMLElement, scroller: HTMLElement } {
            const scroller = document.createElement('div')
            scroller.setAttribute('data-part', 'settings-page-scroll')
            scroller.getBoundingClientRect = () => rect(0, 1000)
            scroller.setPointerCapture = () => {}
            scroller.releasePointerCapture = () => {}
            scroller.hasPointerCapture = () => false
            document.body.appendChild(scroller)
            scrollers.push(scroller)
            const target = document.createElement('div')
            scroller.appendChild(target)
            mounted.push({ target, app: mount(PluginsShellPage, { target, props: {} }) as unknown as Record<string, unknown> })
            flushSync()
            return { target, scroller }
        }

        // jsdom-like environments have no layout: rows are stacked by hand, ROW_PITCH apart.
        function stackRows(target: HTMLElement): void {
            Array.from(target.querySelectorAll<HTMLElement>('[data-part="settings-plugins-item"]')).forEach((row, index) => {
                row.getBoundingClientRect = () => rect(index * ROW_PITCH, ROW_HEIGHT)
            })
        }

        async function arranged(plugins: RisuPlugin[]) {
            installDb(plugins)
            const view = renderScrolled()
            arrange(view.target).click()
            await settle()
            stackRows(view.target)
            return view
        }

        const grip = (target: HTMLElement, name: string) => part(item(target, name), 'settings-plugin-grip')

        beforeEach(() => {
            vi.stubGlobal('requestAnimationFrame', () => 1)
            vi.stubGlobal('cancelAnimationFrame', () => {})
        })

        afterEach(() => {
            for (const scroller of scrollers) scroller.remove()
            scrollers = []
        })

        test('repro: dragging the first row below the third moves the same entries without a reload', async () => {
            const { target, scroller } = await arranged([plugin('a'), plugin('b'), plugin('c')])
            const before = [...DBState.db.plugins]

            expect(grip(target, 'a')).not.toBeNull()
            grip(target, 'a')!.dispatchEvent(pointer('pointerdown', 40))
            scroller.dispatchEvent(pointer('pointermove', 330))
            scroller.dispatchEvent(pointer('pointerup', 330))
            await settle()

            expect(names()).toEqual(['b', 'c', 'a'])
            expect(DBState.db.plugins[2]).toBe(before[0])
            expect(DBState.db.plugins.every((entry) => before.includes(entry))).toBe(true)
            expect(mocks.load).not.toHaveBeenCalled()
        })

        test('repro: dropping a row on its own gap writes nothing', async () => {
            const { target, scroller } = await arranged([plugin('a'), plugin('b'), plugin('c')])
            const list = DBState.db.plugins

            expect(grip(target, 'b')).not.toBeNull()
            grip(target, 'b')!.dispatchEvent(pointer('pointerdown', 140))
            scroller.dispatchEvent(pointer('pointermove', 150))
            scroller.dispatchEvent(pointer('pointerup', 150))
            await settle()

            expect(DBState.db.plugins).toBe(list)
            expect(names()).toEqual(['a', 'b', 'c'])
        })

        test('repro: Escape and a cancelled pointer end the drag without writing', async () => {
            const { target, scroller } = await arranged([plugin('a'), plugin('b'), plugin('c')])
            const list = DBState.db.plugins

            expect(grip(target, 'a')).not.toBeNull()
            grip(target, 'a')!.dispatchEvent(pointer('pointerdown', 40))
            scroller.dispatchEvent(pointer('pointermove', 330))
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
            scroller.dispatchEvent(pointer('pointerup', 330))
            await settle()
            expect(DBState.db.plugins).toBe(list)

            grip(target, 'a')!.dispatchEvent(pointer('pointerdown', 40))
            scroller.dispatchEvent(pointer('pointermove', 330))
            scroller.dispatchEvent(pointer('pointercancel', 330))
            scroller.dispatchEvent(pointer('pointerup', 330))
            await settle()
            expect(DBState.db.plugins).toBe(list)
            expect(names()).toEqual(['a', 'b', 'c'])
        })

        test('repro: a change to the list during a drag ends it without writing', async () => {
            const { target, scroller } = await arranged([plugin('a'), plugin('b'), plugin('c'), plugin('d')])

            // The drop gap (below b) is still a valid move in the shortened list, so only the abort keeps the write away.
            expect(grip(target, 'a')).not.toBeNull()
            grip(target, 'a')!.dispatchEvent(pointer('pointerdown', 40))
            scroller.dispatchEvent(pointer('pointermove', 150))
            DBState.db.plugins = DBState.db.plugins.filter((entry) => entry.name !== 'd')
            await settle()
            const after = DBState.db.plugins
            scroller.dispatchEvent(pointer('pointerup', 150))
            await settle()

            expect(DBState.db.plugins).toBe(after)
            expect(names()).toEqual(['a', 'b', 'c'])
        })

        test('repro: no row has a grip outside Arrange; in Arrange the grip is hidden from assistive tech and the arrows stay', async () => {
            installDb([plugin('a'), plugin('b')])
            const view = renderScrolled()
            expect(part(view.target, 'settings-plugin-grip')).toBeNull()

            arrange(view.target).click()
            await settle()
            const handle = grip(view.target, 'a')
            expect(handle).not.toBeNull()
            expect(handle!.getAttribute('aria-hidden')).toBe('true')
            expect(part(item(view.target, 'a'), 'settings-plugin-move-down')).not.toBeNull()
            expect(part(item(view.target, 'b'), 'settings-plugin-move-up')).not.toBeNull()

            arrange(view.target).click()
            await settle()
            expect(part(view.target, 'settings-plugin-grip')).toBeNull()
        })
    })
})

describe('the Plugin Manager display-name offer', () => {
    const banner = (target: HTMLElement) => part(target, 'settings-plugins-offer')

    test('behaviour: no banner when the offer is hidden', async () => {
        installDb([plugin('a')])
        const { target } = render()
        await settle()
        expect(banner(target)).toBeNull()
    })

    test('behaviour: the banner states the count; Import asks the import core once and the banner is asked again', async () => {
        installDb([plugin('a')])
        mocks.offerState.mockImplementation(() => ({ count: 2 }))
        const { target } = render()
        await settle()

        expect(banner(target)!.textContent).toContain(language.pluginImportOfferPluginManager(2))
        const calls = mocks.offerState.mock.calls.length

        mocks.offerState.mockImplementation(() => 'hidden')
        part<HTMLButtonElement>(target, 'settings-plugins-offer-import')!.click()
        await settle()

        expect(mocks.importAliases).toHaveBeenCalledTimes(1)
        expect(mocks.offerState.mock.calls.length).toBeGreaterThan(calls)
        expect(banner(target)).toBeNull()
        expect(mocks.notify).not.toHaveBeenCalled()
    })

    test('behaviour: an import that wrote nothing says so', async () => {
        installDb([plugin('a')])
        mocks.offerState.mockImplementation(() => ({ count: 1 }))
        mocks.importAliases.mockImplementation(async () => ({ status: 'nothing' }))
        const { target } = render()
        await settle()

        part<HTMLButtonElement>(target, 'settings-plugins-offer-import')!.click()
        await settle()

        expect(mocks.notify).toHaveBeenCalledWith(language.pluginImportNothing)
    })

    test('behaviour: Not now records the dismissal for the pluginManager source only and hides the banner', async () => {
        installDb([plugin('a')])
        mocks.offerState.mockImplementation((_running) => mocks.dismiss.mock.calls.length > 0 ? 'hidden' : { count: 1 })
        const { target } = render()
        await settle()

        part<HTMLButtonElement>(target, 'settings-plugins-offer-dismiss')!.click()
        await settle()

        expect(mocks.dismiss).toHaveBeenCalledTimes(1)
        expect(mocks.dismiss).toHaveBeenCalledWith('pluginManager')
        expect(mocks.importAliases).not.toHaveBeenCalled()
        expect(banner(target)).toBeNull()
    })

    test('behaviour: the page hands the import run lock to the offer state, so a running import shows no banner', async () => {
        installDb([plugin('a')])
        mocks.running.mockImplementation(() => true)
        mocks.offerState.mockImplementation((running) => running ? 'hidden' : { count: 1 })
        const { target } = render()
        await settle()

        expect(mocks.offerState).toHaveBeenCalledWith(true)
        expect(banner(target)).toBeNull()
    })
})

describe('renaming a plugin', () => {
    const rename = (target: HTMLElement, name: string) => part<HTMLButtonElement>(item(target, name), 'settings-plugin-rename')!
    const named = (target: HTMLElement, name: string) => part(item(target, name), 'settings-plugin-name')!.textContent
    const withAlias = (alias: string) => {
        installDb([plugin('a'), plugin('b')])
        DBState.db.risutaniumPluginMeta = { v: 1, aliases: [{ name: 'a', alias }] }
    }

    test('behaviour: the prompt offers a cancel answer and starts from the current alias', async () => {
        withAlias('Mine')
        const { target } = render()
        expect(rename(target, 'a').getAttribute('aria-label')).toBe(fillLang(language.pluginsPage.rename, { name: 'Mine' }))

        rename(target, 'a').click()
        await settle()

        expect(mocks.input).toHaveBeenCalledTimes(1)
        const [message, , value, options] = mocks.input.mock.calls[0]
        expect(message).toBe(fillLang(language.pluginsPage.renamePrompt, { name: 'Mine' }))
        expect(value).toBe('Mine')
        expect(options).toEqual({ cancel: ALERT_INPUT_CANCEL })
    })

    test('guard: Cancel changes nothing, even where an alias exists (the sentinel never reaches the writer)', async () => {
        withAlias('Mine')
        const before = JSON.stringify(DBState.db.risutaniumPluginMeta)
        mocks.input.mockImplementation(async (_m, _d, _v, options) => options?.cancel ?? '')
        const { target } = render()

        rename(target, 'a').click()
        await settle()

        expect(JSON.stringify(DBState.db.risutaniumPluginMeta)).toBe(before)
        expect(named(target, 'a')).toBe('Mine')
    })

    test('guard: Back changes nothing (it answers the cancel value, or the prompt stays pending)', async () => {
        withAlias('Mine')
        const before = JSON.stringify(DBState.db.risutaniumPluginMeta)
        mocks.input.mockImplementation(async (_m, _d, _v, options) => options?.cancel ?? '')
        const { target } = render()
        rename(target, 'a').click()
        await settle()
        expect(JSON.stringify(DBState.db.risutaniumPluginMeta)).toBe(before)

        mocks.input.mockImplementation(() => new Promise<string>(() => { }))
        rename(target, 'a').click()
        await settle()
        expect(JSON.stringify(DBState.db.risutaniumPluginMeta)).toBe(before)
        expect(named(target, 'a')).toBe('Mine')
    })

    test('behaviour: a new name replaces the label and the real name moves to the second line', async () => {
        installDb([plugin('a'), plugin('b')])
        mocks.input.mockImplementation(async () => '  My Plugin ')
        const { target } = render()
        expect(part(item(target, 'a'), 'settings-plugin-real-name')!.textContent).toBe('a')

        rename(target, 'a').click()
        await settle()

        expect(named(target, 'a')).toBe('My Plugin')
        expect(part(item(target, 'a'), 'settings-plugin-real-name')!.textContent).toBe('a')
        expect(named(target, 'b')).toBe('Shown b')
        expect(DBState.db.risutaniumPluginMeta).toEqual({ v: 1, aliases: [{ name: 'a', alias: 'My Plugin' }] })
    })

    test('behaviour: an empty answer clears the alias and the label falls back to the display name', async () => {
        withAlias('Mine')
        mocks.input.mockImplementation(async () => '')
        const { target } = render()

        rename(target, 'a').click()
        await settle()

        expect(named(target, 'a')).toBe('Shown a')
        expect(DBState.db.risutaniumPluginMeta).toEqual({ v: 1, aliases: [] })
    })

    test('behaviour: a stored value this version cannot edit is left byte-equal and the user is told', async () => {
        installDb([plugin('a')])
        const stored = { v: 2, aliases: 'x' }
        DBState.db.risutaniumPluginMeta = stored
        mocks.input.mockImplementation(async () => 'New')
        const { target } = render()

        rename(target, 'a').click()
        await settle()
        await sleep(20)

        expect(JSON.stringify(DBState.db.risutaniumPluginMeta)).toBe(JSON.stringify({ v: 2, aliases: 'x' }))
        expect(mocks.notify).toHaveBeenCalledWith(language.pluginMetaUnreadable)
        expect(named(target, 'a')).toBe('Shown a')
    })

    test('behaviour: removing a renamed plugin names it by its label in the confirm and the toast', async () => {
        withAlias('Mine')
        const { target } = render()

        part<HTMLButtonElement>(item(target, 'a'), 'settings-plugin-remove')!.click()
        await settle()

        expect(mocks.confirm).toHaveBeenCalledWith(fillLang(language.pluginsPage.removeConfirm, { name: 'Mine' }))
        expect((mocks.undoToast.mock.calls[0][0] as UndoToastInit).text).toBe(fillLang(language.pluginsPage.removed, { name: 'Mine' }))
    })
})

describe('the slow-plugin warning switch', () => {
    const slowSwitch = (target: HTMLElement) => target.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${language.pluginsPage.slowNotice}"]`)

    test('reproducer: absent shows unchecked and mounting writes nothing; a click turns it on and another off', async () => {
        installDb([])
        const { target } = render()
        await settle()
        const box = slowSwitch(target)!

        expect(box).not.toBeNull()
        expect(box.checked).toBe(false)
        expect(Object.hasOwn(DBState.db, 'pluginSlowNotice')).toBe(false)
        box.click()
        await settle()
        expect(DBState.db.pluginSlowNotice).toBe(true)
        box.click()
        await settle()
        expect(DBState.db.pluginSlowNotice).toBe(false)
    })

    test('reproducer: a stored true shows checked', async () => {
        installDb([])
        DBState.db.pluginSlowNotice = true
        const { target } = render()
        await settle()

        expect(slowSwitch(target)!.checked).toBe(true)
    })
})
