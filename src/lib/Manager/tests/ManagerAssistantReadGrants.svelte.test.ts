// @vitest-environment jsdom

/**
 * The list of the characters one assistant may always read. REAL: the component and the permission store module over a
 * memory byte store, written by the store's own producer. MOCKED: `stores.svelte` (a `$state` `DBState`) and the app store.
 * Synthetic data only. (NR) = new rule with no base behavior to reproduce.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { addReadGrant, APPDATA_READ_GRANTS_KEY, readGrantsOf, resetReadGrantsForTests } from 'src/ts/process/mcp/appdata/appDataReadGrants'
import { DBState } from 'src/ts/stores.svelte'
import ManagerAssistantReadGrants from '../ManagerAssistantReadGrants.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
let store: MemoryByteStore

function mountList(initial: { assistantId?: string, readsEpoch?: string, disabled?: boolean } = {}) {
    const props = $state({ assistantId: 'as-1', readsEpoch: 'e1', disabled: false, ...initial })
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerAssistantReadGrants, { target, props }), target })
    flushSync()
    return { target, props }
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const names = (root: ParentNode) => Array.from(root.querySelectorAll('[data-testid="manager-read-grant-name"]'), (node) => node.textContent)
const removeButtons = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLButtonElement>('[data-testid="manager-read-grant-row"] button'))

async function rowsShown(target: HTMLElement, expected: string[]): Promise<void> {
    await vi.waitFor(() => expect(names(target)).toEqual(expected), { timeout: 5000 })
}

async function allow(...chaIds: string[]): Promise<void> {
    for (const chaId of chaIds) expect(await addReadGrant('as-1', chaId, 'e1')).toBe(true)
}

/** Removes the row at `index` as a keyboard user does, with the focus on its button. */
async function removeAt(target: HTMLElement, index: number, left: string[]): Promise<void> {
    const button = removeButtons(target)[index]
    button.focus()
    button.click()
    await rowsShown(target, left)
    // The focus moves once the new rows are drawn.
    await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body), { timeout: 5000 })
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetReadGrantsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    DBState.db = {
        characters: [
            { chaId: 'bob', name: 'Bob' }, { chaId: 'cara', name: 'Cara' }, { chaId: 'dan', name: 'Dan', trashTime: 1 },
        ],
    } as unknown as typeof DBState.db
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    vi.restoreAllMocks()
})

describe('U1 the list of always allowed characters', () => {
    test('(NR) rows show the name, the date and a named Remove; a trashed character keeps its name and a missing one is unknown', async () => {
        await allow('bob', 'dan', 'gone')
        expect(await addReadGrant('as-1', 'cara', 'e0')).toBe(true)
        expect(await addReadGrant('as-2', 'cara', 'e1')).toBe(true)
        const unknown = language.errors.coldStorageUnknownCharacterName
        const { target } = mountList()

        expect(byId(target, 'manager-read-grants-heading')?.getAttribute('aria-busy')).toBe('true')
        await rowsShown(target, ['Bob', 'Dan', unknown])
        expect(byId(target, 'manager-read-grants-heading')?.getAttribute('aria-busy')).toBe('false')
        const at = (await readGrantsOf('as-1', 'e1')).entries.get('bob')!
        expect(byId(target, 'manager-read-grant-date')?.textContent).toBe(language.utility.toolGrants.grantedOn(new Date(at).toLocaleDateString()))
        expect(removeButtons(target).map((button) => button.getAttribute('aria-label')))
            .toEqual(['Bob', 'Dan', unknown].map((name) => language.utility.manager.folders.removeFor(name)))
        expect(removeButtons(target)[0].className).toContain('min-h-11 min-w-11')
    })

    test('(NR) with no entries it says so', async () => {
        const { target } = mountList()
        await vi.waitFor(() => expect(byId(target, 'manager-read-grants-empty')?.textContent).toBe(language.utility.manager.readGrants.empty))
        expect(removeButtons(target)).toEqual([])
    })

    test('(NR) a newer file shows one line and no Remove, and is left as it is', async () => {
        const newer = '{"v":2,"assistants":{"as-1":{"bob":{"at":1700000000000,"epoch":"e1"}}}}'
        store.files.set(APPDATA_READ_GRANTS_KEY, new TextEncoder().encode(newer))
        const { target } = mountList()
        await vi.waitFor(() => expect(byId(target, 'manager-read-grants-unreadable')?.textContent).toBe(language.utility.manager.readGrants.unreadable))
        expect(removeButtons(target)).toEqual([])
        expect(new TextDecoder().decode(store.files.get(APPDATA_READ_GRANTS_KEY))).toBe(newer)
    })

    test('(NR) removing the middle, the last and the only row removes the entry and moves the focus', async () => {
        await allow('bob', 'cara', 'dan')
        const { target } = mountList()
        await rowsShown(target, ['Bob', 'Cara', 'Dan'])

        await removeAt(target, 1, ['Bob', 'Dan'])
        expect(document.activeElement).toBe(removeButtons(target)[1])
        expect([...(await readGrantsOf('as-1', 'e1')).entries.keys()]).toEqual(['bob', 'dan'])

        await removeAt(target, 1, ['Bob'])
        expect(document.activeElement).toBe(removeButtons(target)[0])

        await removeAt(target, 0, [])
        expect(document.activeElement).toBe(byId(target, 'manager-read-grants-heading'))
        expect(byId(target, 'manager-read-grants-empty')).not.toBeNull()
    })

    test('(NR) a removal that cannot be saved keeps the row and the focus and raises an alert', async () => {
        await allow('bob')
        const { target } = mountList()
        await rowsShown(target, ['Bob'])
        store.failWrite = () => new Error('disk full')
        const button = removeButtons(target)[0]
        button.focus()
        button.click()

        await vi.waitFor(() => expect(byId(target, 'manager-read-grant-failed')?.textContent).toBe(language.utility.manager.readGrants.removeFailed), { timeout: 5000 })
        expect(byId(target, 'manager-read-grant-failed')?.getAttribute('role')).toBe('alert')
        expect(names(target)).toEqual(['Bob'])
        expect(document.activeElement).toBe(removeButtons(target)[0])

        store.failWrite = null
        removeButtons(target)[0].click()
        await rowsShown(target, [])
    })

    test('(NR) while disabled a Remove does nothing', async () => {
        await allow('bob')
        const { target } = mountList({ disabled: true })
        await rowsShown(target, ['Bob'])
        expect(removeButtons(target)[0].disabled).toBe(true)
    })

    test('(NR) a slow read of an earlier epoch never replaces the newer one', async () => {
        await allow('bob')
        expect(await addReadGrant('as-1', 'cara', 'e2')).toBe(true)
        let release: () => void = () => {}
        const held = new Promise<void>((resolve) => { release = resolve })
        const real = store.read.bind(store)
        const read = vi.spyOn(store, 'read').mockImplementationOnce(async (key) => {
            const result = await real(key)
            await held
            return result
        })
        const { target, props } = mountList()
        await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1), { timeout: 5000 })

        props.readsEpoch = 'e2'
        flushSync()
        await rowsShown(target, ['Cara'])
        release()
        await new Promise((resolve) => setTimeout(resolve, 20))
        flushSync()
        expect(names(target)).toEqual(['Cara'])
    })
})
