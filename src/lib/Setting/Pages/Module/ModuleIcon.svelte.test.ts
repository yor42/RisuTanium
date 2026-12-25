// @vitest-environment jsdom

/**
 * The module icon in the REAL Modules page and the REAL module picker of a chat, over a real `$state` database. MOCKED:
 * the image lookup (it resolves to `src:<key>`), so no asset store is needed.
 */
import { flushSync, mount, unmount, type Component } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const h = vi.hoisted(() => ({ lookup: vi.fn() }))

vi.mock(import('src/ts/media/charImageLookups'), () => ({
    useCharImageLookups: () => ({
        getIf: (_slot: string, use: boolean, loc: string, type: string, empty: string | null) => use ? h.lookup(loc, type) : empty,
    }),
}) as unknown as typeof import('src/ts/media/charImageLookups'))

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = { alertStore: writable({ type: 'none', msg: '' }) }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        SettingsMenuIndex: writable(0),
        settingsOpen: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/process/modules'), () => ({
    exportModule: vi.fn(), exportModuleLegacy: vi.fn(), importModule: vi.fn(), refreshModules: vi.fn(),
}) as unknown as typeof import('src/ts/process/modules'))
vi.mock(import('src/ts/process/mcp/mcp'), () => ({ importMCPModule: vi.fn() }) as unknown as typeof import('src/ts/process/mcp/mcp'))
vi.mock(import('src/ts/interchangeability'), () => ({ convertModuleToCharacter: vi.fn() }) as unknown as typeof import('src/ts/interchangeability'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({ checkCharOrder: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/gui/tooltip'), () => ({ tooltip: () => ({}) }) as unknown as typeof import('src/ts/gui/tooltip'))
vi.mock('src/lib/Setting/Pages/Module/ModuleMenu.svelte', () => ({ default: () => {} }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import { STAND_IN_ICON_KEY } from 'src/ts/process/moduleIcon'
import ModuleChatMenu from './ModuleChatMenu.svelte'
import ModuleSettings from './ModuleSettings.svelte'

let app: Record<string, unknown> | null = null

async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    flushSync()
}

async function show(component: Component, icons: (string | undefined)[], extra: Record<string, unknown> = {}): Promise<HTMLElement> {
    DBState.db = {
        modules: icons.map((icon, i) => ({ name: `m${i}`, description: '', id: `id-${i}`, ...(icon === undefined ? {} : { icon }) })),
        enabledModules: [], moduleIntergration: '', characters: [{ chatPage: 0, chats: [{ modules: [] }], modules: [] }], ...extra,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(component, { target, props: {} }) as Record<string, unknown>
    await settle()
    return target
}

const iconsIn = (target: HTMLElement) => Array.from(target.querySelectorAll<HTMLImageElement>('[data-testid="module-icon"]'))

afterEach(async () => {
    if (app) await unmount(app as never)
    app = null
    document.body.innerHTML = ''
    h.lookup.mockReset()
})

describe.each([
    ['the Modules page', ModuleSettings as unknown as Component],
    ['the module picker of a chat', ModuleChatMenu as unknown as Component],
])('module icons in %s', (_name, component) => {
    test('only a module with an icon of its own gets a picture, a decorative thumbnail', async () => {
        h.lookup.mockImplementation(async (loc: string) => 'src:' + loc)
        const target = await show(component, ['assets/a.png', undefined, '', STAND_IN_ICON_KEY, 'https://example.com/x.png'])
        const icons = iconsIn(target)
        expect(icons.map((img) => img.getAttribute('src'))).toEqual(['src:assets/a.png'])
        expect(icons[0].getAttribute('alt')).toBe('')
        expect(h.lookup.mock.calls).toEqual([['assets/a.png', 'thumb']])
        for (const name of ['m0', 'm1', 'm2', 'm3', 'm4']) {
            expect(target.textContent).toContain(name)
        }
    })

    test('a picture that is missing, unreadable or fails to load is not drawn, and a new icon is', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        h.lookup.mockImplementation(async (loc: string) => {
            if (loc === 'assets/throws.png') throw new Error('unreadable')
            return loc === 'assets/gone.png' ? '' : 'src:' + loc
        })
        const target = await show(component, ['assets/gone.png', 'assets/throws.png', 'assets/broken.png'])
        expect(iconsIn(target)).toHaveLength(1)
        iconsIn(target)[0].dispatchEvent(new Event('error'))
        flushSync()
        expect(iconsIn(target)).toHaveLength(0)
        DBState.db.modules[2].icon = 'assets/new.png'
        flushSync()
        await settle()
        expect(iconsIn(target).map((img) => img.getAttribute('src'))).toEqual(['src:assets/new.png'])
    })

    test('nothing is looked up or drawn while images are hidden', async () => {
        const target = await show(component, ['assets/a.png'], { hideAllImages: true })
        expect(iconsIn(target)).toHaveLength(0)
        expect(h.lookup).not.toHaveBeenCalled()
    })
})
