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
    android: false,
    order: [] as string[],
    status: null as unknown,
    statusReads: 0,
    errors: [] as unknown[],
    during: null as null | (() => Promise<void>),
    /** Whether the host's chunk loads. A switch and not a second `doMock` of the same path: the runner resolves the two in parallel, so either could win. */
    hostLoads: true,
}))

vi.mock(import('../../../ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../../ts/stores.svelte'))
vi.mock('../../../ts/storage/tauriByteTransport', () => ({ isDesktopTransport: () => page.desktop, isAndroidTransport: () => page.android }))
vi.mock('../../../ts/alert', () => ({ alertError: (error: unknown) => { page.errors.push(error) } }))

function mockChunks(): void {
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
        pressCheck: async () => { page.order.push('check'); await page.during?.() },
        pressCleanUp: async () => { page.order.push('clean') },
        pressChangePassword: async () => { page.order.push('password') },
        pressRename: async () => { page.order.push('rename') },
        pressSaveList: async () => { page.order.push('save-list') },
        pressForget: async () => { page.order.push('forget'); await page.during?.() },
        loadSyncHost: () => import('../../SyncFolder/SyncHost.svelte'),
    }))
    vi.doMock('../../SyncFolder/SyncHost.svelte', () => {
        if (!page.hostLoads) {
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

/** A loaded chunk takes as long as the runner needs, so a test waits for what the chunk did, never for a number of rounds. */
const until = async (check: () => void): Promise<void> => {
    await vi.waitFor(check, { timeout: 20_000, interval: 5 })
    await settle()
}

async function show(): Promise<void> {
    mounted.push(mount(DataSyncFolderRow, { target: document.body, props: {} }))
    await (page.desktop ? until(() => expect(page.statusReads).toBeGreaterThan(0)) : settle())
}

const main = () => document.querySelector<HTMLButtonElement>('[data-sync-action="press"]')!
const other = () => document.querySelector<HTMLButtonElement>('[data-sync-action="choose"]')
const actionOf = (kind: string) => document.querySelector<HTMLButtonElement>(`[data-sync-action="${kind}"]`)
const more = () => document.querySelector<HTMLButtonElement>('[data-sync-more]')
const shownActions = () => [...document.querySelectorAll<HTMLButtonElement>('button')].map(button => button.textContent?.trim())

beforeEach(() => {
    vi.resetModules()
    page.desktop = true
    page.android = false
    page.order.length = 0
    page.errors.length = 0
    page.statusReads = 0
    page.during = null
    page.status = status()
    page.hostLoads = true
    mockChunks()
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
        await until(() => expect(page.order).toEqual(['host', 'choose']))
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
        await until(() => expect(page.statusReads).toBe(2))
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

describe('the row on a phone', () => {
    afterEach(() => { vi.unstubAllEnvs() })

    async function onPhone(): Promise<void> {
        page.desktop = false
        page.android = true
        // A build without the measurement flag, as every release build is.
        vi.stubEnv('VITE_RISU_MEASURE', '')
        mounted.push(mount(DataSyncFolderRow, { target: document.body, props: {} }))
        await settle()
    }

    test('T1 it is enabled, reads the status and a press starts the flow', async () => {
        await onPhone()
        expect(main().getAttribute('aria-disabled')).toBeNull()
        await until(() => expect(page.statusReads).toBeGreaterThan(0))
        expect(document.querySelector('[data-sync-reason]')).toBeNull()
        main().click()
        await until(() => expect(page.order).toEqual(['host', 'press']))
    })

    test('T24 it offers to forget, and has no clean-up and no list of deletes', async () => {
        await onPhone()
        await until(() => expect(more()).not.toBeNull())
        expect(main().getAttribute('aria-disabled')).toBeNull()
        expect(document.querySelector('[data-sync-reason]')).toBeNull()
        more()!.click()
        await settle()
        expect(shownActions()).toEqual([
            texts.sync, texts.tools.checkRepair, texts.tools.more,
            texts.tools.changePassword, texts.tools.changeName, texts.tools.forgetFolder,
        ])
        main().click()
        await until(() => expect(page.order).toEqual(['host', 'press']))
    })
})

describe('a press', () => {
    test('loads the host before it starts, and returns the focus to the button when it ends', async () => {
        await show()
        main().focus()
        page.during = async () => { (document.activeElement as HTMLElement).blur() }
        main().click()
        await until(() => expect(page.statusReads).toBe(2))
        expect(page.order).toEqual(['host', 'press'])
        expect(document.activeElement).toBe(main())
    })

    test('the focus is not taken from a control the person moved to', async () => {
        const elsewhere = document.createElement('input')
        document.body.appendChild(elsewhere)
        await show()
        page.during = async () => { elsewhere.focus() }
        main().click()
        await until(() => expect(page.statusReads).toBe(2))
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
        await until(() => expect(page.statusReads).toBe(2))
        expect(document.activeElement).not.toBe(main())
    })

    test('a chunk that cannot load ends in an error alert, with nothing started', async () => {
        page.hostLoads = false
        await show()
        main().click()
        await until(() => expect(page.errors).toHaveLength(1))
        expect(page.order).toEqual([])
    })
})

describe('the upkeep buttons', () => {
    test('a folder that is set up offers Sync, Check and repair, Clean up and More', async () => {
        await show()
        await until(() => expect(more()).not.toBeNull())
        expect(shownActions()).toEqual([texts.sync, texts.tools.checkRepair, texts.tools.cleanUp, texts.tools.more])
        expect(more()!.getAttribute('aria-expanded')).toBe('false')
        expect(more()!.getAttribute('aria-label')).toBe(texts.tools.moreLabel)
        more()!.click()
        await settle()
        expect(more()!.getAttribute('aria-expanded')).toBe('true')
        expect(shownActions().slice(4)).toEqual(
            [texts.tools.changePassword, texts.tools.changeName, texts.tools.saveDeletes, texts.tools.forgetFolder])
        expect(document.getElementById(more()!.getAttribute('aria-controls')!)!.querySelectorAll('button')).toHaveLength(4)
    })

    test.each(['check', 'clean', 'password', 'rename', 'save-list', 'forget'])('%s loads the host first and starts its own press', async kind => {
        await show()
        await until(() => expect(more()).not.toBeNull())
        more()!.click()
        await settle()
        actionOf(kind)!.click()
        await until(() => expect(page.order).toEqual(['host', kind]))
    })

    test('the focus returns to the pressed button', async () => {
        await show()
        await until(() => expect(more()).not.toBeNull())
        page.during = async () => { (document.activeElement as HTMLElement).blur() }
        actionOf('check')!.focus()
        actionOf('check')!.click()
        await until(() => expect(page.statusReads).toBe(2))
        expect(document.activeElement).toBe(actionOf('check'))
    })

    test('after a press that removed its button the focus goes to the main button', async () => {
        await show()
        await until(() => expect(more()).not.toBeNull())
        more()!.click()
        await settle()
        page.during = async () => {
            page.status = status({ state: 'none', paired: false, name: null })
            ;(document.activeElement as HTMLElement).blur()
        }
        actionOf('forget')!.focus()
        actionOf('forget')!.click()
        await until(() => expect(page.statusReads).toBe(2))
        expect(actionOf('forget')).toBeNull()
        expect(main().textContent?.trim()).toBe(texts.chooseFolder)
        expect(document.activeElement).toBe(main())
    })

    test('while a press that is no Sync runs, everything is disabled and the main button keeps its name', async () => {
        await show()
        await until(() => expect(more()).not.toBeNull())
        hostState.running = true
        hostState.upkeep = true
        await settle()
        expect(main().textContent?.trim()).toBe(texts.sync)
        const buttons = [...document.querySelectorAll('button')]
        expect(buttons.map(button => button.getAttribute('aria-disabled'))).toEqual(buttons.map(() => 'true'))
        more()!.click()
        actionOf('check')!.click()
        await settle()
        expect(more()!.getAttribute('aria-expanded')).toBe('false')
        // A press that got through would have finished loading, and be in the order, before the row is free again.
        hostState.running = false
        hostState.upkeep = false
        await until(() => expect(actionOf('check')!.getAttribute('aria-disabled')).toBeNull())
        expect(page.order).toEqual([])
        actionOf('check')!.click()
        await until(() => expect(page.order).toEqual(['host', 'check']))
    })

    test.each([
        ['chosen, set-up not finished', status({ paired: false, name: null }), [texts.finishSetup, texts.chooseAnotherFolder, texts.tools.forgetFolder]],
        ['unreadable', status({ state: 'unreadable' }), [texts.chooseAnotherFolder, texts.tools.forgetFolder]],
        ['no folder', status({ state: 'none', paired: false, name: null }), [texts.chooseFolder]],
    ] as const)('%s offers %#', async (_name, held, buttons) => {
        page.status = held
        await show()
        await until(() => expect(shownActions()).toEqual(buttons))
    })

    test('forgetting is offered when the settings cannot be read', async () => {
        page.status = status({ state: 'unreadable' })
        await show()
        await until(() => expect(actionOf('forget')).not.toBeNull())
        actionOf('forget')!.click()
        await until(() => expect(page.order).toEqual(['host', 'forget']))
    })
})
