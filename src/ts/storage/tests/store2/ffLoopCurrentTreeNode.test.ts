// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { withCurrentTree } from 'src/ts/storage/store2/saveLoop'
import type { OpenedBackend } from './fenceFixtures'
import { bootB, ffSetup, ffTeardown, ffWorldOver, openNamed, signal, takenBy } from './ffFixtures'
import { runLoopOver } from './lineFixtures'

/**
 * `withCurrentTree` on a page that commits nothing of its own, over the real Node server (a child process). The scheduled runner
 * reads waiting replies against this proof. A pass here says nothing about a real browser.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

let opened: OpenedBackend | null = null

beforeEach(() => {
    ffSetup()
})

afterEach(async () => {
    ffTeardown()
    await opened?.close()
    opened = null
})

describe('the proof of a current tree on a page with no commit of its own', () => {
    test('it is refused right after another page\'s commit and holds once the fast-forward took that commit', async () => {
        opened = await openNamed('node')
        const backend = opened.backend
        const { page: other } = await ffWorldOver(backend)
        const page = await bootB(backend)
        const loop = runLoopOver(page.context, page.db)
        const read = () => page.db.username
        const before = read()
        await vi.waitFor(async () => expect(await withCurrentTree(read)).toEqual({ current: true, value: before }))

        await other.commitEdit((db) => { db.username = 'from the other page' })
        expect(await withCurrentTree(read)).toEqual({ current: false })

        signal(loop)
        await takenBy(page, backend)
        expect(await withCurrentTree(read)).toEqual({ current: true, value: 'from the other page' })
        expect(loop.crashed).toEqual([])
    })
})
