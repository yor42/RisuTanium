// @vitest-environment jsdom

/**
 * The row of the sync folder on the Data page: its states, off desktop, the two chunks a press loads first and the focus
 * after a press (T1-PLATFORM and the row states). The flow and the host are mocked; the status is scripted.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SyncFolderStatus } from '../../../ts/drive/sync/syncNative'

const page = vi.hoisted(() => ({
    desktop: true,
    order: [] as string[],
    status: null as unknown,
    statusReads: 0,
    errors: [] as unknown[],
    during: null as null | (() => Promise<void>),
}))

vi.mock(import('../../../ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../../ts/stores.svelte'))
vi.mock('../../../ts/storage/tauriByteTransport', () => ({ isDesktopTransport: () => page.desktop }))
vi.mock('../../../ts/alert', () => ({ alertError: (error: unknown) => { page.errors.push(error) } }))

function mockChunks(hostLoads: boolean): void {
    vi.doMock('../../../ts/syncFolder/flow.svelte', () => ({
        readFolderStatus: async () => {
            page.statusReads += 1
            return page.status
        },
        pressSync: async () => {
            page.order.push('press')
            await page.during?.()
        },
        chooseAnotherFolder: async () => { page.order.push('choose') },
        loadSyncHost: () => import('../../SyncFolder/SyncHost.svelte'),
    }))
    vi.doMock('../../SyncFolder/SyncHost.svelte', () => {
        if (!hostLoads) {
            throw new Error('the chunk did not load')
        }
        page.order.push('host')
        return { default: () => { } }
    })
}

import { language } from '../../../lang'
import { alertStore } from '../../../ts/stores.svelte'
import { hostState, resetHostStateForTests } from '../../../ts/syncFolder/hostState.svelte'
import DataSyncFolderRow from './DataSyncFolderRow.svelte'

const mounted: Array<ReturnType<typeof mount>> = []
const texts = language.syncFolder

const status = (patch: Partial<SyncFolderStatus> = {}): SyncFolderStatus => ({
    state: 'bound', label: 'sync', driveRoot: false, running: false, paired: true, name: 'Office', hostName: null, tag: 'abcdefgh', ...patch,
})

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await tick()
        await new Promise(resolve => setTimeout(resolve, 0))
    }
}

async function show(): Promise<void> {
    mounted.push(mount(DataSyncFolderRow, { target: document.body, props: {} }))
    await settle()
}

const main = () => document.querySelector<HTMLButtonElement>('[data-sync-action="press"]')!
const other = () => document.querySelector<HTMLButtonElement>('[data-sync-action="choose"]')

beforeEach(() => {
    vi.resetModules()
    page.desktop = true
    page.order.length = 0
    page.errors.length = 0
    page.statusReads = 0
    page.during = null
    page.status = status()
    mockChunks(true)
})

afterEach(async () => {
    for (const app of mounted.splice(0)) await unmount(app)
    document.body.replaceChildren()
    resetHostStateForTests()
    alertStore.set({ type: 'none', msg: '' } as never)
})

describe('the states of the row', () => {
    test.each([
        ['no folder', status({ state: 'none', paired: false, name: null }), texts.chooseFolder, false],
        ['chosen, set-up not finished', status({ paired: false, name: null }), texts.finishSetup, true],
        ['ready', status(), texts.sync, false],
    ] as const)('%s', async (_name, held, label, another) => {
        page.status = held
        await show()
        expect(main().textContent?.trim()).toBe(label)
        expect(main().hasAttribute('aria-disabled')).toBe(false)
        expect(other() !== null).toBe(another)
    })

    test('an unreadable state shows its text and leaves "Choose another folder"', async () => {
        page.status = status({ state: 'unreadable' })
        await show()
        expect(document.querySelector('[data-sync-state]')!.textContent).toBe(texts.folder.unreadable)
        expect(main()).toBeNull()
        expect(other()!.textContent?.trim()).toBe(texts.chooseAnotherFolder)
        other()!.click()
        await settle()
        expect(page.order).toEqual(['host', 'choose'])
    })

    test('a newer state shows its text and no button', async () => {
        page.status = status({ state: 'newer' })
        await show()
        expect(document.querySelector('[data-sync-state]')!.textContent).toBe(texts.folder.newerSettings)
        expect(document.querySelectorAll('button')).toHaveLength(0)
    })

    test('while a press runs the button says so and is disabled, and the state is read again when it ends', async () => {
        await show()
        expect(page.statusReads).toBe(1)
        hostState.running = true
        await settle()
        expect(main().textContent?.trim()).toBe(texts.syncing)
        expect(main().getAttribute('aria-disabled')).toBe('true')
        main().click()
        await settle()
        expect(page.order).toEqual([])
        hostState.running = false
        await settle()
        expect(page.statusReads).toBe(2)
    })

    test('the last result is a polite live region that is there before it has lines', async () => {
        await show()
        const region = document.querySelector('[data-sync-last]')!
        expect(region.getAttribute('aria-live')).toBe('polite')
        expect(region.textContent?.trim()).toBe('')
        hostState.lastResult = ['Up to date.', 'Old files stay.']
        await settle()
        expect([...region.querySelectorAll('p')].map(line => line.textContent)).toEqual(['Up to date.', 'Old files stay.'])
    })
})

describe('T1-PLATFORM: off desktop', () => {
    test('the button is aria-disabled with its reason, and a press does nothing', async () => {
        page.desktop = false
        await show()
        expect(main().getAttribute('aria-disabled')).toBe('true')
        const reason = document.getElementById(main().getAttribute('aria-describedby')!)!
        expect(reason.textContent).toBe(texts.folder.desktopOnly)
        main().click()
        await settle()
        expect(page.order).toEqual([])
        expect(page.statusReads).toBe(0)
    })
})

describe('a press', () => {
    test('loads the host before it starts, and returns the focus to the button when it ends', async () => {
        await show()
        main().focus()
        page.during = async () => { (document.activeElement as HTMLElement).blur() }
        main().click()
        await settle()
        expect(page.order).toEqual(['host', 'press'])
        expect(document.activeElement).toBe(main())
    })

    test('the focus is not taken from a control the person moved to', async () => {
        const elsewhere = document.createElement('input')
        document.body.appendChild(elsewhere)
        await show()
        page.during = async () => { elsewhere.focus() }
        main().click()
        await settle()
        expect(document.activeElement).toBe(elsewhere)
    })

    test('a press while an alert covers the page leaves the focus to the alert', async () => {
        await show()
        page.during = async () => {
            ;(document.activeElement as HTMLElement | null)?.blur()
            alertStore.set({ type: 'error', msg: 'x' } as never)
        }
        main().focus()
        main().click()
        await settle()
        expect(document.activeElement).not.toBe(main())
    })

    test('a chunk that cannot load ends in an error alert, with nothing started', async () => {
        vi.resetModules()
        mockChunks(false)
        await show()
        main().click()
        await settle()
        expect(page.errors).toHaveLength(1)
        expect(page.order).toEqual([])
    })
})
