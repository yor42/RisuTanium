// @vitest-environment happy-dom

/**
 * T3-SHOWN on the old "Backup & Files" page: `UserSettings.svelte` shows the sync folder row in every build (MC-16961), and off
 * desktop the button is disabled with its reason (MC-12977). It is the row component of the new Settings screen, so both screens
 * have the same texts and start the same flow. The flow is mocked; its own tests cover what a press does.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const page = vi.hoisted(() => ({ desktop: true, pressSync: vi.fn(async () => { }) }))

vi.mock('src/ts/storage/tauriByteTransport', async (original) => ({
    ...await original<typeof import('src/ts/storage/tauriByteTransport')>(),
    isDesktopTransport: () => page.desktop,
}))
vi.mock('src/ts/syncFolder/flow.svelte', () => ({
    readFolderStatus: async () => ({ state: 'none', label: null, driveRoot: false, running: false, paired: false, name: null, hostName: null, tag: null }),
    loadSyncHost: async () => { },
    pressSync: page.pressSync,
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }) }
})
vi.mock('src/ts/drive/settingsRestore', () => ({ restoreFromBinFile: vi.fn(), restoreFromInternalBackup: vi.fn() }))
vi.mock('src/ts/drive/backuplocal', () => ({ SaveLocalBackup: vi.fn(), SavePartialLocalBackup: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('src/ts/storage/exportAsDataset', () => ({ exportAsDataset: vi.fn() }))

import { language } from 'src/lang'
import UserSettings from './UserSettings.svelte'

let component: ReturnType<typeof mount> | null = null
let host: HTMLElement

function show(dev: boolean): void {
    vi.stubEnv('DEV', dev)
    host = document.createElement('div')
    document.body.appendChild(host)
    component = mount(UserSettings, { target: host })
    flushSync()
}

const button = () => host.querySelector<HTMLButtonElement>('[data-sync-row] [data-sync-action="press"]')

beforeEach(() => {
    page.desktop = true
    page.pressSync.mockClear()
})

afterEach(async () => {
    if (component) { await unmount(component) }
    component = null
    host.remove()
    vi.unstubAllEnvs()
})

describe('T3-SHOWN: the old "Backup & Files" page', () => {
    test.each([false, true])('DEV %s: the row is there once, under its own heading, and a press starts the flow', async (dev) => {
        show(dev)
        expect(host.querySelectorAll('[data-sync-row]')).toHaveLength(1)
        expect([...host.querySelectorAll('h3')].map((heading) => heading.textContent?.trim())).toEqual([language.settingsShellDataSyncFolder])
        await vi.waitFor(() => {
            flushSync()
            expect(button()?.textContent?.trim()).toBe(language.syncFolder.chooseFolder)
        }, { timeout: 20_000, interval: 5 })
        expect(button()?.hasAttribute('aria-disabled')).toBe(false)
        button()?.click()
        await vi.waitFor(() => expect(page.pressSync).toHaveBeenCalledTimes(1), { timeout: 20_000, interval: 5 })
    })

    test('off desktop the button is disabled with its reason, and a press starts nothing', async () => {
        page.desktop = false
        show(false)
        expect(button()?.getAttribute('aria-disabled')).toBe('true')
        const reason = document.getElementById(button()?.getAttribute('aria-describedby') ?? '')
        expect(reason?.textContent).toBe(language.syncFolder.folder.desktopOnly)
        button()?.click()
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(page.pressSync).not.toHaveBeenCalled()
    })
})
